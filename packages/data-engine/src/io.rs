use crate::column::{Column, ColumnStorage, DataType};
use crate::error::EngineError;
use crate::frame::Frame;

/// Maximum number of rows sampled during the type-inference pass.
const INFERENCE_SAMPLE_SIZE: usize = 100;

/// Inferred type for a column during the first pass.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InferredType {
    Int64,
    Float64,
    Bool,
    Str,
}

/// Infer the type of a column from sample values.
/// Empty strings are skipped (they could be missing values for any type).
fn infer_column_type(samples: &[&str]) -> InferredType {
    let non_empty: Vec<&str> = samples.iter().copied().filter(|s| !s.is_empty()).collect();

    if non_empty.is_empty() {
        return InferredType::Str;
    }

    // Try i64
    if non_empty.iter().all(|s| s.parse::<i64>().is_ok()) {
        return InferredType::Int64;
    }

    // Try f64
    if non_empty.iter().all(|s| s.parse::<f64>().is_ok()) {
        return InferredType::Float64;
    }

    // Try bool
    if non_empty
        .iter()
        .all(|s| s.eq_ignore_ascii_case("true") || s.eq_ignore_ascii_case("false"))
    {
        return InferredType::Bool;
    }

    InferredType::Str
}

/// Helper for accumulating column values during the second pass.
struct ColumnBuilder {
    name: String,
    dtype: InferredType,
    ints: Vec<i64>,
    floats: Vec<f64>,
    strings: Vec<String>,
    bools: Vec<bool>,
}

impl ColumnBuilder {
    fn new(name: String, dtype: InferredType) -> Self {
        ColumnBuilder {
            name,
            dtype,
            ints: Vec::new(),
            floats: Vec::new(),
            strings: Vec::new(),
            bools: Vec::new(),
        }
    }

    fn push(&mut self, value: &str) {
        match self.dtype {
            InferredType::Int64 => {
                self.ints.push(value.parse::<i64>().unwrap_or(0));
            }
            InferredType::Float64 => {
                self.floats.push(value.parse::<f64>().unwrap_or(0.0));
            }
            InferredType::Bool => {
                self.bools.push(value.eq_ignore_ascii_case("true"));
            }
            InferredType::Str => {
                self.strings.push(value.to_string());
            }
        }
    }

    fn into_column(self) -> Column {
        match self.dtype {
            InferredType::Int64 => Column {
                name: self.name,
                dtype: DataType::Int64,
                storage: ColumnStorage::Int64(self.ints),
            },
            InferredType::Float64 => Column {
                name: self.name,
                dtype: DataType::Float64,
                storage: ColumnStorage::Float64(self.floats),
            },
            InferredType::Bool => Column {
                name: self.name,
                dtype: DataType::Bool,
                storage: ColumnStorage::Bool(self.bools),
            },
            InferredType::Str => Column {
                name: self.name,
                dtype: DataType::String,
                storage: ColumnStorage::Str(self.strings),
            },
        }
    }
}

/// Load a CSV file into a Frame with two-pass type inference.
///
/// First pass: sample up to 100 rows to infer column types.
/// Second pass: read all rows (up to `max_rows`), parsing each value
/// by the inferred type. On parse failure, default values are used
/// (0 for Int64, 0.0 for Float64, false for Bool, "" for String).
pub fn load_csv(path: &str, max_rows: Option<usize>) -> Result<Frame, EngineError> {
    // --- First pass: infer types ---
    let mut rdr = csv::Reader::from_path(path)?;
    let headers: Vec<String> = rdr
        .headers()?
        .iter()
        .map(|h| h.to_string())
        .collect();

    let num_cols = headers.len();
    let mut samples: Vec<Vec<String>> = vec![Vec::new(); num_cols];

    for result in rdr.records().take(INFERENCE_SAMPLE_SIZE) {
        let record = result?;
        for (i, field) in record.iter().enumerate() {
            if i < num_cols {
                samples[i].push(field.to_string());
            }
        }
    }

    let inferred_types: Vec<InferredType> = samples
        .iter()
        .map(|col_samples| {
            let refs: Vec<&str> = col_samples.iter().map(|s| s.as_str()).collect();
            infer_column_type(&refs)
        })
        .collect();

    // --- Second pass: read all data ---
    let mut rdr = csv::Reader::from_path(path)?;
    let mut builders: Vec<ColumnBuilder> = headers
        .iter()
        .zip(inferred_types.iter())
        .map(|(name, dtype)| ColumnBuilder::new(name.clone(), *dtype))
        .collect();

    let limit = max_rows.unwrap_or(usize::MAX);
    let mut row_count = 0;

    for result in rdr.records() {
        if row_count >= limit {
            break;
        }
        let record = result?;
        for (i, field) in record.iter().enumerate() {
            if i < builders.len() {
                builders[i].push(field);
            }
        }
        row_count += 1;
    }

    let columns: Vec<Column> = builders.into_iter().map(|b| b.into_column()).collect();
    Ok(Frame::new(columns))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    fn write_test_csv(content: &str) -> NamedTempFile {
        let mut file = NamedTempFile::new().unwrap();
        file.write_all(content.as_bytes()).unwrap();
        file.flush().unwrap();
        file
    }

    #[test]
    fn test_load_csv_type_inference() {
        let csv = "id,name,price,active\n1,foo,10.5,true\n2,bar,20.0,false\n3,,30.0,true";
        let file = write_test_csv(csv);
        let frame = load_csv(file.path().to_str().unwrap(), None).unwrap();

        assert_eq!(frame.row_count, 3);
        assert_eq!(frame.columns.len(), 4);

        // Verify inferred types
        let id_col = frame.get_column("id").unwrap();
        assert_eq!(id_col.dtype, DataType::Int64);

        let name_col = frame.get_column("name").unwrap();
        assert_eq!(name_col.dtype, DataType::String);

        let price_col = frame.get_column("price").unwrap();
        assert_eq!(price_col.dtype, DataType::Float64);

        let active_col = frame.get_column("active").unwrap();
        assert_eq!(active_col.dtype, DataType::Bool);
    }

    #[test]
    fn test_load_csv_values() {
        let csv = "id,name,price,active\n1,foo,10.5,true\n2,bar,20.0,false\n3,,30.0,true";
        let file = write_test_csv(csv);
        let frame = load_csv(file.path().to_str().unwrap(), None).unwrap();

        let id_col = frame.get_column("id").unwrap();
        assert_eq!(id_col.get_i64(0).unwrap(), 1);
        assert_eq!(id_col.get_i64(1).unwrap(), 2);
        assert_eq!(id_col.get_i64(2).unwrap(), 3);

        let name_col = frame.get_column("name").unwrap();
        assert_eq!(name_col.get_str(0).unwrap(), "foo");
        assert_eq!(name_col.get_str(1).unwrap(), "bar");
        assert_eq!(name_col.get_str(2).unwrap(), ""); // empty field

        let price_col = frame.get_column("price").unwrap();
        assert_eq!(price_col.get_f64(0).unwrap(), 10.5);
        assert_eq!(price_col.get_f64(1).unwrap(), 20.0);
        assert_eq!(price_col.get_f64(2).unwrap(), 30.0);

        let active_col = frame.get_column("active").unwrap();
        assert_eq!(active_col.get_bool(0).unwrap(), true);
        assert_eq!(active_col.get_bool(1).unwrap(), false);
        assert_eq!(active_col.get_bool(2).unwrap(), true);
    }

    #[test]
    fn test_load_csv_max_rows() {
        let csv = "id,name,price,active\n1,foo,10.5,true\n2,bar,20.0,false\n3,,30.0,true";
        let file = write_test_csv(csv);
        let frame = load_csv(file.path().to_str().unwrap(), Some(2)).unwrap();

        assert_eq!(frame.row_count, 2);

        let id_col = frame.get_column("id").unwrap();
        assert_eq!(id_col.get_i64(0).unwrap(), 1);
        assert_eq!(id_col.get_i64(1).unwrap(), 2);
        assert_eq!(id_col.len(), 2);
    }

    #[test]
    fn test_load_csv_all_strings() {
        let csv = "a,b\nhello,world\nfoo,bar";
        let file = write_test_csv(csv);
        let frame = load_csv(file.path().to_str().unwrap(), None).unwrap();

        assert_eq!(frame.row_count, 2);
        let a = frame.get_column("a").unwrap();
        assert_eq!(a.dtype, DataType::String);
        assert_eq!(a.get_str(0).unwrap(), "hello");
    }

    #[test]
    fn test_load_csv_empty_file_with_headers() {
        let csv = "a,b,c\n";
        let file = write_test_csv(csv);
        let frame = load_csv(file.path().to_str().unwrap(), None).unwrap();

        assert_eq!(frame.row_count, 0);
        assert_eq!(frame.column_names(), vec!["a", "b", "c"]);
    }

    #[test]
    fn test_infer_column_type_int() {
        assert_eq!(
            infer_column_type(&["1", "2", "3", "-5"]),
            InferredType::Int64
        );
    }

    #[test]
    fn test_infer_column_type_float() {
        assert_eq!(
            infer_column_type(&["1.5", "2.0", "3.14"]),
            InferredType::Float64
        );
    }

    #[test]
    fn test_infer_column_type_bool() {
        assert_eq!(
            infer_column_type(&["true", "false", "True", "FALSE"]),
            InferredType::Bool
        );
    }

    #[test]
    fn test_infer_column_type_string() {
        assert_eq!(
            infer_column_type(&["hello", "world"]),
            InferredType::Str
        );
    }

    #[test]
    fn test_infer_column_type_mixed_becomes_string() {
        assert_eq!(
            infer_column_type(&["1", "hello", "3"]),
            InferredType::Str
        );
    }

    #[test]
    fn test_infer_column_type_empty_samples() {
        assert_eq!(infer_column_type(&[]), InferredType::Str);
    }

    #[test]
    fn test_infer_skips_empty_strings() {
        // All non-empty values are ints, so should infer Int64
        assert_eq!(
            infer_column_type(&["1", "", "3"]),
            InferredType::Int64
        );
    }

    #[test]
    fn test_load_csv_parse_failure_uses_defaults() {
        // price column inferred as Float64 from first rows, but "bad" can't parse
        let csv = "val\n1.5\n2.5\nbad";
        let file = write_test_csv(csv);
        // First pass will see 1.5, 2.5, bad -> not all f64, so it becomes String
        let frame = load_csv(file.path().to_str().unwrap(), None).unwrap();
        let col = frame.get_column("val").unwrap();
        // Since "bad" is in the sample, inference will make it String
        assert_eq!(col.dtype, DataType::String);
    }
}
