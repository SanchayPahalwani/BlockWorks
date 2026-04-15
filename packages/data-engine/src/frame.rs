use crate::column::Column;
use crate::error::EngineError;

/// A data frame: a collection of named columns of equal length.
#[derive(Debug, Clone)]
pub struct Frame {
    pub columns: Vec<Column>,
    pub row_count: usize,
}

impl Frame {
    /// Create a new Frame from a vector of columns.
    /// Panics if columns have different lengths.
    pub fn new(columns: Vec<Column>) -> Self {
        if columns.is_empty() {
            return Frame {
                columns,
                row_count: 0,
            };
        }

        let row_count = columns[0].len();
        for col in &columns[1..] {
            if col.len() != row_count {
                panic!(
                    "All columns must have the same length. Expected {}, column '{}' has {}",
                    row_count,
                    col.name,
                    col.len()
                );
            }
        }

        Frame { columns, row_count }
    }

    /// Get a column by name.
    pub fn get_column(&self, name: &str) -> Result<&Column, EngineError> {
        self.columns
            .iter()
            .find(|c| c.name == name)
            .ok_or_else(|| EngineError::ColumnNotFound(name.to_string()))
    }

    /// Return the names of all columns.
    pub fn column_names(&self) -> Vec<&str> {
        self.columns.iter().map(|c| c.name.as_str()).collect()
    }

    /// Select a subset of rows by index, returning a new Frame.
    pub fn select_rows(&self, indices: &[usize]) -> Result<Frame, EngineError> {
        let mut new_columns = Vec::with_capacity(self.columns.len());

        for col in &self.columns {
            let new_col = select_column_rows(col, indices)?;
            new_columns.push(new_col);
        }

        Ok(Frame {
            row_count: indices.len(),
            columns: new_columns,
        })
    }

    /// Add a column to the frame. Errors if the column length doesn't match row_count.
    pub fn add_column(&mut self, col: Column) -> Result<(), EngineError> {
        if !self.columns.is_empty() && col.len() != self.row_count {
            return Err(EngineError::InvalidOperation(format!(
                "Column '{}' has {} rows, expected {}",
                col.name,
                col.len(),
                self.row_count
            )));
        }
        if self.columns.is_empty() {
            self.row_count = col.len();
        }
        self.columns.push(col);
        Ok(())
    }
}

/// Helper to select rows from a single column by indices.
fn select_column_rows(col: &Column, indices: &[usize]) -> Result<Column, EngineError> {
    use crate::column::ColumnStorage;

    let storage = match &col.storage {
        ColumnStorage::Int64(v) => {
            let mut out = Vec::with_capacity(indices.len());
            for &i in indices {
                out.push(*v.get(i).ok_or_else(|| {
                    EngineError::InvalidOperation(format!(
                        "Row index {} out of bounds for column '{}'",
                        i, col.name
                    ))
                })?);
            }
            ColumnStorage::Int64(out)
        }
        ColumnStorage::Float64(v) => {
            let mut out = Vec::with_capacity(indices.len());
            for &i in indices {
                out.push(*v.get(i).ok_or_else(|| {
                    EngineError::InvalidOperation(format!(
                        "Row index {} out of bounds for column '{}'",
                        i, col.name
                    ))
                })?);
            }
            ColumnStorage::Float64(out)
        }
        ColumnStorage::Str(v) => {
            let mut out = Vec::with_capacity(indices.len());
            for &i in indices {
                out.push(
                    v.get(i)
                        .cloned()
                        .ok_or_else(|| {
                            EngineError::InvalidOperation(format!(
                                "Row index {} out of bounds for column '{}'",
                                i, col.name
                            ))
                        })?,
                );
            }
            ColumnStorage::Str(out)
        }
        ColumnStorage::Bool(v) => {
            let mut out = Vec::with_capacity(indices.len());
            for &i in indices {
                out.push(*v.get(i).ok_or_else(|| {
                    EngineError::InvalidOperation(format!(
                        "Row index {} out of bounds for column '{}'",
                        i, col.name
                    ))
                })?);
            }
            ColumnStorage::Bool(out)
        }
    };

    Ok(Column {
        name: col.name.clone(),
        dtype: col.dtype.clone(),
        storage,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::column::Column;

    fn sample_frame() -> Frame {
        let ids = Column::new_i64("id", vec![1, 2, 3, 4, 5]);
        let names = Column::new_str(
            "name",
            vec![
                "alice".into(),
                "bob".into(),
                "charlie".into(),
                "dave".into(),
                "eve".into(),
            ],
        );
        let scores = Column::new_f64("score", vec![90.0, 85.5, 72.3, 95.1, 88.0]);
        Frame::new(vec![ids, names, scores])
    }

    #[test]
    fn test_frame_creation() {
        let frame = sample_frame();
        assert_eq!(frame.row_count, 5);
        assert_eq!(frame.columns.len(), 3);
    }

    #[test]
    fn test_get_column() {
        let frame = sample_frame();
        let col = frame.get_column("name").unwrap();
        assert_eq!(col.get_str(0).unwrap(), "alice");
        assert_eq!(col.len(), 5);

        // Non-existent column
        assert!(frame.get_column("missing").is_err());
    }

    #[test]
    fn test_column_names() {
        let frame = sample_frame();
        let names = frame.column_names();
        assert_eq!(names, vec!["id", "name", "score"]);
    }

    #[test]
    fn test_select_rows() {
        let frame = sample_frame();
        let sub = frame.select_rows(&[0, 2, 4]).unwrap();
        assert_eq!(sub.row_count, 3);

        let id_col = sub.get_column("id").unwrap();
        assert_eq!(id_col.get_i64(0).unwrap(), 1);
        assert_eq!(id_col.get_i64(1).unwrap(), 3);
        assert_eq!(id_col.get_i64(2).unwrap(), 5);

        let name_col = sub.get_column("name").unwrap();
        assert_eq!(name_col.get_str(0).unwrap(), "alice");
        assert_eq!(name_col.get_str(1).unwrap(), "charlie");
        assert_eq!(name_col.get_str(2).unwrap(), "eve");

        let score_col = sub.get_column("score").unwrap();
        assert_eq!(score_col.get_f64(0).unwrap(), 90.0);
        assert_eq!(score_col.get_f64(2).unwrap(), 88.0);
    }

    #[test]
    fn test_select_rows_out_of_bounds() {
        let frame = sample_frame();
        assert!(frame.select_rows(&[0, 100]).is_err());
    }

    #[test]
    fn test_add_column() {
        let mut frame = sample_frame();
        let active = Column::new_bool("active", vec![true, false, true, true, false]);
        frame.add_column(active).unwrap();
        assert_eq!(frame.columns.len(), 4);
        let col = frame.get_column("active").unwrap();
        assert_eq!(col.get_bool(0).unwrap(), true);
    }

    #[test]
    fn test_add_column_wrong_length() {
        let mut frame = sample_frame();
        let bad = Column::new_i64("bad", vec![1, 2]); // wrong length
        assert!(frame.add_column(bad).is_err());
    }

    #[test]
    #[should_panic(expected = "All columns must have the same length")]
    fn test_frame_mismatched_columns_panics() {
        let a = Column::new_i64("a", vec![1, 2, 3]);
        let b = Column::new_i64("b", vec![1, 2]);
        Frame::new(vec![a, b]);
    }

    #[test]
    fn test_empty_frame() {
        let frame = Frame::new(vec![]);
        assert_eq!(frame.row_count, 0);
        assert_eq!(frame.columns.len(), 0);
        assert!(frame.column_names().is_empty());
    }
}
