#[macro_use]
extern crate napi_derive;

pub mod column;
pub mod error;
pub mod frame;
pub mod io;
pub mod ops;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use dashmap::DashMap;
use napi::Result;
use serde_json;

use crate::column::ColumnStorage;
use crate::error::EngineError;
use crate::frame::Frame;
use crate::ops::{AggOp, FilterOp};

struct EngineState {
    frames: DashMap<String, Frame>,
    next_id: AtomicU64,
}

#[napi]
pub struct Engine {
    state: Arc<EngineState>,
}

#[napi]
impl Engine {
    #[napi(constructor)]
    pub fn new() -> Self {
        Engine {
            state: Arc::new(EngineState {
                frames: DashMap::new(),
                next_id: AtomicU64::new(0),
            }),
        }
    }

    fn next_frame_id(&self) -> String {
        let id = self.state.next_id.fetch_add(1, Ordering::SeqCst);
        format!("frame_{}", id)
    }

    fn get_frame(&self, id: &str) -> std::result::Result<Frame, EngineError> {
        self.state
            .frames
            .get(id)
            .map(|r| r.value().clone())
            .ok_or_else(|| EngineError::FrameNotFound(id.to_string()))
    }

    fn store_frame(&self, frame: Frame) -> String {
        let id = self.next_frame_id();
        self.state.frames.insert(id.clone(), frame);
        id
    }

    #[napi]
    pub fn load_csv(&self, path: String, max_rows: Option<u32>) -> Result<String> {
        let frame = io::load_csv(&path, max_rows.map(|n| n as usize))?;
        Ok(self.store_frame(frame))
    }

    #[napi]
    pub fn schema(&self, frame_id: String) -> Result<serde_json::Value> {
        let frame = self.get_frame(&frame_id)?;
        let columns: Vec<serde_json::Value> = frame
            .columns
            .iter()
            .map(|c| {
                serde_json::json!({
                    "name": c.name,
                    "dtype": format!("{:?}", c.dtype),
                })
            })
            .collect();
        Ok(serde_json::json!({
            "columns": columns,
            "rowCount": frame.row_count,
        }))
    }

    #[napi]
    pub fn column_names(&self, frame_id: String) -> Result<Vec<String>> {
        let frame = self.get_frame(&frame_id)?;
        Ok(frame.column_names().into_iter().map(|s| s.to_string()).collect())
    }

    #[napi]
    pub fn row_count(&self, frame_id: String) -> Result<u32> {
        let frame = self.get_frame(&frame_id)?;
        Ok(frame.row_count as u32)
    }

    #[napi]
    pub fn filter(
        &self,
        frame_id: String,
        column: String,
        op: String,
        value: String,
    ) -> Result<String> {
        let frame = self.get_frame(&frame_id)?;
        let filter_op = FilterOp::from_str(&op)?;
        let result = ops::filter_frame(&frame, &column, &filter_op, &value)?;
        Ok(self.store_frame(result))
    }

    #[napi]
    pub fn aggregate(
        &self,
        frame_id: String,
        group_by: Vec<String>,
        ops_json: String,
    ) -> Result<String> {
        let frame = self.get_frame(&frame_id)?;
        let agg_ops: Vec<AggOp> = serde_json::from_str(&ops_json).map_err(|e| {
            EngineError::InvalidOperation(format!("Failed to parse ops_json: {}", e))
        })?;
        let result = ops::aggregate_frame(&frame, &group_by, &agg_ops)?;
        Ok(self.store_frame(result))
    }

    #[napi]
    pub fn sort(&self, frame_id: String, column: String, ascending: bool) -> Result<String> {
        let frame = self.get_frame(&frame_id)?;
        let result = ops::sort_frame(&frame, &column, ascending)?;
        Ok(self.store_frame(result))
    }

    #[napi]
    pub fn get_column_data(
        &self,
        frame_id: String,
        column: String,
    ) -> Result<serde_json::Value> {
        let frame = self.get_frame(&frame_id)?;
        let col = frame.get_column(&column)?;
        let arr: Vec<serde_json::Value> = match &col.storage {
            ColumnStorage::Int64(v) => v.iter().map(|&x| serde_json::json!(x)).collect(),
            ColumnStorage::Float64(v) => v.iter().map(|&x| serde_json::json!(x)).collect(),
            ColumnStorage::Str(v) => v.iter().map(|x| serde_json::json!(x)).collect(),
            ColumnStorage::Bool(v) => v.iter().map(|&x| serde_json::json!(x)).collect(),
        };
        Ok(serde_json::json!(arr))
    }

    #[napi]
    pub fn to_json_page(&self, frame_id: String, offset: u32, limit: u32) -> Result<String> {
        let frame = self.get_frame(&frame_id)?;
        let start = offset as usize;
        let end = std::cmp::min(start + limit as usize, frame.row_count);

        let mut rows: Vec<serde_json::Value> = Vec::new();
        for row_idx in start..end {
            let mut obj = serde_json::Map::new();
            for col in &frame.columns {
                let val = match &col.storage {
                    ColumnStorage::Int64(v) => serde_json::json!(v[row_idx]),
                    ColumnStorage::Float64(v) => serde_json::json!(v[row_idx]),
                    ColumnStorage::Str(v) => serde_json::json!(v[row_idx]),
                    ColumnStorage::Bool(v) => serde_json::json!(v[row_idx]),
                };
                obj.insert(col.name.clone(), val);
            }
            rows.push(serde_json::Value::Object(obj));
        }

        serde_json::to_string(&rows).map_err(|e| {
            napi::Error::from_reason(format!("JSON serialization error: {}", e))
        })
    }

    #[napi]
    pub fn drop_frame(&self, frame_id: String) -> Result<()> {
        self.state.frames.remove(&frame_id);
        Ok(())
    }
}
