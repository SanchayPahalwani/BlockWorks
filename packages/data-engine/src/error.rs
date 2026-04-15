use std::fmt;

#[derive(Debug)]
pub enum EngineError {
    ColumnNotFound(String),
    FrameNotFound(String),
    TypeMismatch { expected: String, got: String },
    CsvError(String),
    InvalidOperation(String),
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            EngineError::ColumnNotFound(name) => write!(f, "Column not found: {}", name),
            EngineError::FrameNotFound(id) => write!(f, "Frame not found: {}", id),
            EngineError::TypeMismatch { expected, got } => {
                write!(f, "Type mismatch: expected {}, got {}", expected, got)
            }
            EngineError::CsvError(msg) => write!(f, "CSV error: {}", msg),
            EngineError::InvalidOperation(msg) => write!(f, "Invalid operation: {}", msg),
        }
    }
}

impl std::error::Error for EngineError {}

impl From<EngineError> for napi::Error {
    fn from(err: EngineError) -> Self {
        napi::Error::from_reason(err.to_string())
    }
}

impl From<csv::Error> for EngineError {
    fn from(err: csv::Error) -> Self {
        EngineError::CsvError(err.to_string())
    }
}
