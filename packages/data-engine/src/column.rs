use crate::error::EngineError;

/// Data type enum exposed to JS via napi.
#[napi(string_enum)]
#[derive(Debug, PartialEq, Eq)]
pub enum DataType {
    Int64,
    Float64,
    String,
    Bool,
}

/// Internal column storage — not exposed to JS directly.
#[derive(Debug, Clone)]
pub enum ColumnStorage {
    Int64(Vec<i64>),
    Float64(Vec<f64>),
    Str(Vec<String>),
    Bool(Vec<bool>),
}

/// A single named column with a data type and storage.
#[derive(Debug, Clone)]
pub struct Column {
    pub name: String,
    pub dtype: DataType,
    pub storage: ColumnStorage,
}

impl Column {
    pub fn new_i64(name: impl Into<String>, data: Vec<i64>) -> Self {
        Column {
            name: name.into(),
            dtype: DataType::Int64,
            storage: ColumnStorage::Int64(data),
        }
    }

    pub fn new_f64(name: impl Into<String>, data: Vec<f64>) -> Self {
        Column {
            name: name.into(),
            dtype: DataType::Float64,
            storage: ColumnStorage::Float64(data),
        }
    }

    pub fn new_str(name: impl Into<String>, data: Vec<String>) -> Self {
        Column {
            name: name.into(),
            dtype: DataType::String,
            storage: ColumnStorage::Str(data),
        }
    }

    pub fn new_bool(name: impl Into<String>, data: Vec<bool>) -> Self {
        Column {
            name: name.into(),
            dtype: DataType::Bool,
            storage: ColumnStorage::Bool(data),
        }
    }

    /// Number of elements in this column.
    pub fn len(&self) -> usize {
        match &self.storage {
            ColumnStorage::Int64(v) => v.len(),
            ColumnStorage::Float64(v) => v.len(),
            ColumnStorage::Str(v) => v.len(),
            ColumnStorage::Bool(v) => v.len(),
        }
    }

    /// Get value as f64. Works for Float64 columns directly
    /// and for Int64 columns via cast.
    pub fn get_f64(&self, index: usize) -> Result<f64, EngineError> {
        match &self.storage {
            ColumnStorage::Float64(v) => v.get(index).copied().ok_or_else(|| {
                EngineError::InvalidOperation(format!("Index {} out of bounds", index))
            }),
            ColumnStorage::Int64(v) => v.get(index).map(|&x| x as f64).ok_or_else(|| {
                EngineError::InvalidOperation(format!("Index {} out of bounds", index))
            }),
            _ => Err(EngineError::TypeMismatch {
                expected: "Float64 or Int64".to_string(),
                got: format!("{:?}", self.dtype),
            }),
        }
    }

    /// Get value as i64. Only works for Int64 columns.
    pub fn get_i64(&self, index: usize) -> Result<i64, EngineError> {
        match &self.storage {
            ColumnStorage::Int64(v) => v.get(index).copied().ok_or_else(|| {
                EngineError::InvalidOperation(format!("Index {} out of bounds", index))
            }),
            _ => Err(EngineError::TypeMismatch {
                expected: "Int64".to_string(),
                got: format!("{:?}", self.dtype),
            }),
        }
    }

    /// Get value as string reference. Only works for String columns.
    pub fn get_str(&self, index: usize) -> Result<&str, EngineError> {
        match &self.storage {
            ColumnStorage::Str(v) => v.get(index).map(|s| s.as_str()).ok_or_else(|| {
                EngineError::InvalidOperation(format!("Index {} out of bounds", index))
            }),
            _ => Err(EngineError::TypeMismatch {
                expected: "String".to_string(),
                got: format!("{:?}", self.dtype),
            }),
        }
    }

    /// Get value as bool. Only works for Bool columns.
    pub fn get_bool(&self, index: usize) -> Result<bool, EngineError> {
        match &self.storage {
            ColumnStorage::Bool(v) => v.get(index).copied().ok_or_else(|| {
                EngineError::InvalidOperation(format!("Index {} out of bounds", index))
            }),
            _ => Err(EngineError::TypeMismatch {
                expected: "Bool".to_string(),
                got: format!("{:?}", self.dtype),
            }),
        }
    }

    /// Get a string representation of the value at the given index.
    pub fn get_string_repr(&self, index: usize) -> Result<String, EngineError> {
        match &self.storage {
            ColumnStorage::Int64(v) => v
                .get(index)
                .map(|x| x.to_string())
                .ok_or_else(|| {
                    EngineError::InvalidOperation(format!("Index {} out of bounds", index))
                }),
            ColumnStorage::Float64(v) => v
                .get(index)
                .map(|x| x.to_string())
                .ok_or_else(|| {
                    EngineError::InvalidOperation(format!("Index {} out of bounds", index))
                }),
            ColumnStorage::Str(v) => v
                .get(index)
                .cloned()
                .ok_or_else(|| {
                    EngineError::InvalidOperation(format!("Index {} out of bounds", index))
                }),
            ColumnStorage::Bool(v) => v
                .get(index)
                .map(|x| x.to_string())
                .ok_or_else(|| {
                    EngineError::InvalidOperation(format!("Index {} out of bounds", index))
                }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_int64_column() {
        let col = Column::new_i64("ids", vec![1, 2, 3]);
        assert_eq!(col.name, "ids");
        assert_eq!(col.dtype, DataType::Int64);
        assert_eq!(col.len(), 3);
        assert_eq!(col.get_i64(0).unwrap(), 1);
        assert_eq!(col.get_i64(2).unwrap(), 3);
        // get_f64 should work via cast
        assert_eq!(col.get_f64(1).unwrap(), 2.0);
        // get_str should fail with TypeMismatch
        assert!(col.get_str(0).is_err());
        // get_string_repr should work
        assert_eq!(col.get_string_repr(0).unwrap(), "1");
    }

    #[test]
    fn test_float64_column() {
        let col = Column::new_f64("prices", vec![1.5, 2.5, 3.5]);
        assert_eq!(col.name, "prices");
        assert_eq!(col.dtype, DataType::Float64);
        assert_eq!(col.len(), 3);
        assert_eq!(col.get_f64(0).unwrap(), 1.5);
        assert_eq!(col.get_f64(2).unwrap(), 3.5);
        // get_i64 should fail
        assert!(col.get_i64(0).is_err());
        assert_eq!(col.get_string_repr(1).unwrap(), "2.5");
    }

    #[test]
    fn test_string_column() {
        let col = Column::new_str("names", vec!["a".into(), "b".into(), "c".into()]);
        assert_eq!(col.name, "names");
        assert_eq!(col.dtype, DataType::String);
        assert_eq!(col.len(), 3);
        assert_eq!(col.get_str(0).unwrap(), "a");
        assert_eq!(col.get_str(2).unwrap(), "c");
        // get_f64 should fail
        assert!(col.get_f64(0).is_err());
        assert_eq!(col.get_string_repr(1).unwrap(), "b");
    }

    #[test]
    fn test_bool_column() {
        let col = Column::new_bool("flags", vec![true, false, true]);
        assert_eq!(col.name, "flags");
        assert_eq!(col.dtype, DataType::Bool);
        assert_eq!(col.len(), 3);
        assert_eq!(col.get_bool(0).unwrap(), true);
        assert_eq!(col.get_bool(1).unwrap(), false);
        // get_i64 should fail
        assert!(col.get_i64(0).is_err());
        assert_eq!(col.get_string_repr(0).unwrap(), "true");
        assert_eq!(col.get_string_repr(1).unwrap(), "false");
    }

    #[test]
    fn test_index_out_of_bounds() {
        let col = Column::new_i64("x", vec![1]);
        assert!(col.get_i64(5).is_err());
        assert!(col.get_f64(5).is_err());
        assert!(col.get_string_repr(5).is_err());
    }
}
