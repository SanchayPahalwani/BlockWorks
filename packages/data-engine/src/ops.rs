use std::collections::HashMap;

use serde::Deserialize;

use crate::column::{Column, ColumnStorage};
use crate::error::EngineError;
use crate::frame::Frame;

// ── FilterOp ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FilterOp {
    Eq,
    Neq,
    Gt,
    Lt,
    Gte,
    Lte,
    Contains,
    StartsWith,
}

impl FilterOp {
    pub fn from_str(s: &str) -> Result<Self, EngineError> {
        match s.to_lowercase().as_str() {
            "eq" => Ok(FilterOp::Eq),
            "neq" => Ok(FilterOp::Neq),
            "gt" => Ok(FilterOp::Gt),
            "lt" => Ok(FilterOp::Lt),
            "gte" => Ok(FilterOp::Gte),
            "lte" => Ok(FilterOp::Lte),
            "contains" => Ok(FilterOp::Contains),
            "startswith" | "starts_with" => Ok(FilterOp::StartsWith),
            _ => Err(EngineError::InvalidOperation(format!(
                "Unknown filter op: {}",
                s
            ))),
        }
    }
}

const EPSILON: f64 = 1e-10;

pub fn filter_frame(
    frame: &Frame,
    column: &str,
    op: &FilterOp,
    value: &str,
) -> Result<Frame, EngineError> {
    let col = frame.get_column(column)?;

    let indices: Vec<usize> = match &col.storage {
        ColumnStorage::Int64(v) => {
            // Contains/StartsWith invalid for numeric
            if matches!(op, FilterOp::Contains | FilterOp::StartsWith) {
                return Err(EngineError::InvalidOperation(format!(
                    "Operation {:?} not supported for Int64 column '{}'",
                    op, column
                )));
            }
            let parsed: i64 = value.parse().map_err(|_| {
                EngineError::TypeMismatch {
                    expected: "i64".to_string(),
                    got: value.to_string(),
                }
            })?;
            v.iter()
                .enumerate()
                .filter(|(_, &x)| match op {
                    FilterOp::Eq => x == parsed,
                    FilterOp::Neq => x != parsed,
                    FilterOp::Gt => x > parsed,
                    FilterOp::Lt => x < parsed,
                    FilterOp::Gte => x >= parsed,
                    FilterOp::Lte => x <= parsed,
                    _ => unreachable!(),
                })
                .map(|(i, _)| i)
                .collect()
        }
        ColumnStorage::Float64(v) => {
            if matches!(op, FilterOp::Contains | FilterOp::StartsWith) {
                return Err(EngineError::InvalidOperation(format!(
                    "Operation {:?} not supported for Float64 column '{}'",
                    op, column
                )));
            }
            let parsed: f64 = value.parse().map_err(|_| {
                EngineError::TypeMismatch {
                    expected: "f64".to_string(),
                    got: value.to_string(),
                }
            })?;
            v.iter()
                .enumerate()
                .filter(|(_, &x)| match op {
                    FilterOp::Eq => (x - parsed).abs() < EPSILON,
                    FilterOp::Neq => (x - parsed).abs() >= EPSILON,
                    FilterOp::Gt => x > parsed,
                    FilterOp::Lt => x < parsed,
                    FilterOp::Gte => x >= parsed,
                    FilterOp::Lte => x <= parsed,
                    _ => unreachable!(),
                })
                .map(|(i, _)| i)
                .collect()
        }
        ColumnStorage::Str(v) => {
            v.iter()
                .enumerate()
                .filter(|(_, x)| match op {
                    FilterOp::Eq => x.as_str() == value,
                    FilterOp::Neq => x.as_str() != value,
                    FilterOp::Gt => x.as_str() > value,
                    FilterOp::Lt => x.as_str() < value,
                    FilterOp::Gte => x.as_str() >= value,
                    FilterOp::Lte => x.as_str() <= value,
                    FilterOp::Contains => x.contains(value),
                    FilterOp::StartsWith => x.starts_with(value),
                })
                .map(|(i, _)| i)
                .collect()
        }
        ColumnStorage::Bool(v) => {
            if !matches!(op, FilterOp::Eq | FilterOp::Neq) {
                return Err(EngineError::InvalidOperation(format!(
                    "Operation {:?} not supported for Bool column '{}'",
                    op, column
                )));
            }
            let parsed: bool = match value.to_lowercase().as_str() {
                "true" => true,
                "false" => false,
                _ => {
                    return Err(EngineError::TypeMismatch {
                        expected: "bool (true/false)".to_string(),
                        got: value.to_string(),
                    })
                }
            };
            v.iter()
                .enumerate()
                .filter(|(_, &x)| match op {
                    FilterOp::Eq => x == parsed,
                    FilterOp::Neq => x != parsed,
                    _ => unreachable!(),
                })
                .map(|(i, _)| i)
                .collect()
        }
    };

    frame.select_rows(&indices)
}

// ── AggOp ───────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Deserialize)]
pub struct AggOp {
    pub column: String,
    pub func: String,
    #[serde(rename = "outputName")]
    pub output_name: Option<String>,
}

pub fn aggregate_frame(
    frame: &Frame,
    group_by: &[String],
    ops: &[AggOp],
) -> Result<Frame, EngineError> {
    // Validate group_by columns exist
    for name in group_by {
        frame.get_column(name)?;
    }
    // Validate agg columns exist
    for op in ops {
        frame.get_column(&op.column)?;
    }

    // Build groups: key = vector of string representations of group-by values
    let mut groups: HashMap<Vec<String>, Vec<usize>> = HashMap::new();

    if group_by.is_empty() {
        // All rows in one group
        let all_indices: Vec<usize> = (0..frame.row_count).collect();
        groups.insert(vec![], all_indices);
    } else {
        for row_idx in 0..frame.row_count {
            let mut key = Vec::with_capacity(group_by.len());
            for gb_col_name in group_by {
                let col = frame.get_column(gb_col_name)?;
                key.push(col.get_string_repr(row_idx)?);
            }
            groups.entry(key).or_default().push(row_idx);
        }
    }

    // Collect sorted group keys for deterministic output
    let mut group_keys: Vec<Vec<String>> = groups.keys().cloned().collect();
    group_keys.sort();

    let num_groups = group_keys.len();

    // Build output columns: group-by columns (String type) + result columns (Float64)
    let mut output_columns: Vec<Column> = Vec::new();

    // Group-by columns
    for (gb_idx, gb_col_name) in group_by.iter().enumerate() {
        let values: Vec<String> = group_keys.iter().map(|k| k[gb_idx].clone()).collect();
        output_columns.push(Column::new_str(gb_col_name.clone(), values));
    }

    // Aggregation result columns
    for agg_op in ops {
        let col = frame.get_column(&agg_op.column)?;
        let func_lower = agg_op.func.to_lowercase();
        let out_name = agg_op
            .output_name
            .clone()
            .unwrap_or_else(|| format!("{}_{}", func_lower, agg_op.column));

        let mut result_values: Vec<f64> = Vec::with_capacity(num_groups);

        for key in &group_keys {
            let indices = &groups[key];

            let val = match func_lower.as_str() {
                "count" => indices.len() as f64,
                "sum" => {
                    let mut s = 0.0;
                    for &i in indices {
                        s += col.get_f64(i)?;
                    }
                    s
                }
                "mean" => {
                    let mut s = 0.0;
                    for &i in indices {
                        s += col.get_f64(i)?;
                    }
                    s / indices.len() as f64
                }
                "min" => {
                    let mut m = f64::INFINITY;
                    for &i in indices {
                        let v = col.get_f64(i)?;
                        if v < m {
                            m = v;
                        }
                    }
                    m
                }
                "max" => {
                    let mut m = f64::NEG_INFINITY;
                    for &i in indices {
                        let v = col.get_f64(i)?;
                        if v > m {
                            m = v;
                        }
                    }
                    m
                }
                _ => {
                    return Err(EngineError::InvalidOperation(format!(
                        "Unknown aggregation function: {}",
                        agg_op.func
                    )));
                }
            };

            result_values.push(val);
        }

        output_columns.push(Column::new_f64(out_name, result_values));
    }

    Ok(Frame::new(output_columns))
}

// ── Sort ────────────────────────────────────────────────────────────────────

pub fn sort_frame(
    frame: &Frame,
    column: &str,
    ascending: bool,
) -> Result<Frame, EngineError> {
    let col = frame.get_column(column)?;
    let mut indices: Vec<usize> = (0..frame.row_count).collect();

    match &col.storage {
        ColumnStorage::Int64(v) => {
            indices.sort_by(|&a, &b| {
                let cmp = v[a].cmp(&v[b]);
                if ascending { cmp } else { cmp.reverse() }
            });
        }
        ColumnStorage::Float64(v) => {
            indices.sort_by(|&a, &b| {
                let cmp = v[a].partial_cmp(&v[b]).unwrap_or(std::cmp::Ordering::Equal);
                if ascending { cmp } else { cmp.reverse() }
            });
        }
        ColumnStorage::Str(v) => {
            indices.sort_by(|&a, &b| {
                let cmp = v[a].cmp(&v[b]);
                if ascending { cmp } else { cmp.reverse() }
            });
        }
        ColumnStorage::Bool(v) => {
            indices.sort_by(|&a, &b| {
                let cmp = v[a].cmp(&v[b]);
                if ascending { cmp } else { cmp.reverse() }
            });
        }
    }

    frame.select_rows(&indices)
}

// ── Tests ───────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::column::Column;

    fn make_numeric_frame() -> Frame {
        let names = Column::new_str(
            "name",
            vec![
                "a".into(),
                "b".into(),
                "c".into(),
                "d".into(),
                "e".into(),
            ],
        );
        let values = Column::new_f64("value", vec![10.0, 15.0, 20.0, 25.0, 30.0]);
        Frame::new(vec![names, values])
    }

    #[test]
    fn test_filter_numeric_gt() {
        let frame = make_numeric_frame();
        let op = FilterOp::from_str("gt").unwrap();
        let result = filter_frame(&frame, "value", &op, "15.0").unwrap();
        assert_eq!(result.row_count, 3); // 20, 25, 30
        let col = result.get_column("value").unwrap();
        assert_eq!(col.get_f64(0).unwrap(), 20.0);
        assert_eq!(col.get_f64(1).unwrap(), 25.0);
        assert_eq!(col.get_f64(2).unwrap(), 30.0);
    }

    #[test]
    fn test_filter_string_contains() {
        let names = Column::new_str(
            "city",
            vec![
                "New York".into(),
                "Newark".into(),
                "Boston".into(),
                "New Orleans".into(),
            ],
        );
        let frame = Frame::new(vec![names]);
        let op = FilterOp::from_str("contains").unwrap();
        let result = filter_frame(&frame, "city", &op, "New").unwrap();
        assert_eq!(result.row_count, 3); // New York, Newark, New Orleans
    }

    #[test]
    fn test_aggregate_group_by_sum() {
        let product = Column::new_str(
            "product",
            vec![
                "A".into(),
                "B".into(),
                "A".into(),
                "B".into(),
                "A".into(),
            ],
        );
        let price = Column::new_f64("price", vec![10.0, 20.0, 30.0, 40.0, 50.0]);
        let frame = Frame::new(vec![product, price]);

        let ops = vec![AggOp {
            column: "price".to_string(),
            func: "Sum".to_string(),
            output_name: None,
        }];

        let result = aggregate_frame(&frame, &["product".to_string()], &ops).unwrap();
        assert_eq!(result.row_count, 2);

        // Groups should be sorted: A, B
        let prod_col = result.get_column("product").unwrap();
        assert_eq!(prod_col.get_str(0).unwrap(), "A");
        assert_eq!(prod_col.get_str(1).unwrap(), "B");

        let sum_col = result.get_column("sum_price").unwrap();
        assert_eq!(sum_col.get_f64(0).unwrap(), 90.0); // 10+30+50
        assert_eq!(sum_col.get_f64(1).unwrap(), 60.0); // 20+40
    }

    #[test]
    fn test_aggregate_no_group_count() {
        let values = Column::new_f64("val", vec![1.0, 2.0, 3.0, 4.0, 5.0]);
        let frame = Frame::new(vec![values]);

        let ops = vec![AggOp {
            column: "val".to_string(),
            func: "Count".to_string(),
            output_name: None,
        }];

        let result = aggregate_frame(&frame, &[], &ops).unwrap();
        assert_eq!(result.row_count, 1);
        let count_col = result.get_column("count_val").unwrap();
        assert_eq!(count_col.get_f64(0).unwrap(), 5.0);
    }

    #[test]
    fn test_sort_ascending() {
        let values = Column::new_f64("val", vec![30.0, 10.0, 20.0, 50.0, 40.0]);
        let labels = Column::new_str(
            "label",
            vec![
                "c".into(),
                "a".into(),
                "b".into(),
                "e".into(),
                "d".into(),
            ],
        );
        let frame = Frame::new(vec![values, labels]);

        let result = sort_frame(&frame, "val", true).unwrap();
        let col = result.get_column("val").unwrap();
        assert_eq!(col.get_f64(0).unwrap(), 10.0);
        assert_eq!(col.get_f64(1).unwrap(), 20.0);
        assert_eq!(col.get_f64(2).unwrap(), 30.0);
        assert_eq!(col.get_f64(3).unwrap(), 40.0);
        assert_eq!(col.get_f64(4).unwrap(), 50.0);
    }

    #[test]
    fn test_sort_descending() {
        let values = Column::new_i64("val", vec![3, 1, 2, 5, 4]);
        let frame = Frame::new(vec![values]);

        let result = sort_frame(&frame, "val", false).unwrap();
        let col = result.get_column("val").unwrap();
        assert_eq!(col.get_i64(0).unwrap(), 5);
        assert_eq!(col.get_i64(1).unwrap(), 4);
        assert_eq!(col.get_i64(2).unwrap(), 3);
        assert_eq!(col.get_i64(3).unwrap(), 2);
        assert_eq!(col.get_i64(4).unwrap(), 1);
    }
}
