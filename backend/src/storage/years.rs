use crate::{
    domain::{summary::HistoricalSummary, transaction::Transaction},
    storage::atomic,
};
use csv::{ReaderBuilder, StringRecord, WriterBuilder};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    str::FromStr,
};

const TRANSACTION_FIELDS: [&str; 7] = [
    "date",
    "amount",
    "currency",
    "type",
    "rawDescription",
    "category",
    "notes",
];
const SUMMARY_FIELDS: [&str; 4] = ["type", "category", "currency", "amount"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum YearState {
    Missing,
    Open,
    Summarized,
}

impl YearState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Missing => "missing",
            Self::Open => "open",
            Self::Summarized => "summarized",
        }
    }
}

#[derive(Clone, Debug)]
pub struct SummaryRecord {
    pub kind: String,
    pub category: String,
    pub currency: String,
    pub amount: String,
}

fn year_dir(home: &Path, year: i32) -> PathBuf {
    home.join("data").join(year.to_string())
}

pub fn transactions_path(home: &Path, year: i32) -> PathBuf {
    year_dir(home, year).join("transactions.csv")
}

pub fn summary_path(home: &Path, year: i32) -> PathBuf {
    year_dir(home, year).join("summary.csv")
}

pub fn groups_snapshot_path(home: &Path, year: i32) -> PathBuf {
    year_dir(home, year).join("groups.json")
}

pub fn state(home: &Path, year: i32) -> YearState {
    if summary_path(home, year).exists() {
        YearState::Summarized
    } else if transactions_path(home, year).exists() {
        YearState::Open
    } else {
        YearState::Missing
    }
}

pub fn list_years(home: &Path) -> Result<Vec<i32>, String> {
    let directory = home.join("data");
    if !directory.exists() {
        return Ok(Vec::new());
    }
    let mut years = Vec::new();
    for item in fs::read_dir(directory).map_err(|error| error.to_string())? {
        let item = item.map_err(|error| error.to_string())?;
        if item
            .file_type()
            .map_err(|error| error.to_string())?
            .is_dir()
        {
            if let Some(year) = item.file_name().to_str().and_then(|name| name.parse().ok()) {
                years.push(year);
            }
        }
    }
    years.sort();
    Ok(years)
}

fn record_value<'a>(row: &'a StringRecord, headers: &StringRecord, key: &str) -> &'a str {
    headers
        .iter()
        .position(|header| header == key)
        .and_then(|index| row.get(index))
        .unwrap_or("")
}

pub fn load_transactions(home: &Path, year: i32) -> Result<Vec<Transaction>, String> {
    let path = transactions_path(home, year);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let mut reader = ReaderBuilder::new()
        .flexible(true)
        .from_path(path)
        .map_err(|error| error.to_string())?;
    let headers = reader.headers().map_err(|error| error.to_string())?.clone();
    let mut rows = Vec::new();
    for record in reader.records() {
        let row = record.map_err(|error| error.to_string())?;
        rows.push(Transaction {
            date: record_value(&row, &headers, "date").into(),
            amount: record_value(&row, &headers, "amount").into(),
            currency: record_value(&row, &headers, "currency").into(),
            kind: record_value(&row, &headers, "type").into(),
            raw_description: record_value(&row, &headers, "rawDescription").into(),
            category: record_value(&row, &headers, "category").into(),
            notes: record_value(&row, &headers, "notes").into(),
        });
    }
    Ok(rows)
}

pub fn save_transactions(home: &Path, year: i32, rows: &[Transaction]) -> Result<(), String> {
    let mut rows = rows.to_vec();
    rows.sort_by(|left, right| left.date.cmp(&right.date));
    let mut writer = WriterBuilder::new()
        .has_headers(false)
        .from_writer(Vec::new());
    writer
        .write_record(TRANSACTION_FIELDS)
        .map_err(|error| error.to_string())?;
    for row in rows {
        writer.serialize(row).map_err(|error| error.to_string())?;
    }
    let bytes = writer.into_inner().map_err(|error| error.to_string())?;
    atomic::write(&transactions_path(home, year), &bytes)
}

pub fn read_summary(home: &Path, year: i32) -> Result<Vec<SummaryRecord>, String> {
    let path = summary_path(home, year);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let mut reader = ReaderBuilder::new()
        .from_path(path)
        .map_err(|error| error.to_string())?;
    let headers = reader.headers().map_err(|error| error.to_string())?.clone();
    reader
        .records()
        .map(|record| {
            let row = record.map_err(|error| error.to_string())?;
            Ok(SummaryRecord {
                kind: record_value(&row, &headers, "type").into(),
                category: record_value(&row, &headers, "category").into(),
                currency: record_value(&row, &headers, "currency").into(),
                amount: record_value(&row, &headers, "amount").into(),
            })
        })
        .collect()
}

pub fn summary_warnings(home: &Path, year: i32) -> Result<Vec<String>, String> {
    let path = summary_path(home, year);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let mut reader = ReaderBuilder::new()
        .from_path(path)
        .map_err(|error| error.to_string())?;
    let headers = reader.headers().map_err(|error| error.to_string())?.clone();
    let mut warnings = Vec::new();
    for (index, record) in reader.records().enumerate() {
        let row = record.map_err(|error| error.to_string())?;
        let amount = record_value(&row, &headers, "amount");
        if rust_decimal::Decimal::from_str(amount).is_err() {
            warnings.push(format!(
                "line {}: invalid amount {amount:?} for category {:?}",
                index + 2,
                record_value(&row, &headers, "category")
            ));
        }
    }
    Ok(warnings)
}

pub fn load_summary(home: &Path, year: i32) -> Result<Vec<HistoricalSummary>, String> {
    read_summary(home, year).map(|rows| {
        rows.into_iter()
            .filter(|row| rust_decimal::Decimal::from_str(&row.amount).is_ok())
            .map(|row| HistoricalSummary {
                year,
                kind: row.kind,
                category: row.category,
                currency: row.currency,
                amount: row.amount,
            })
            .collect()
    })
}

pub fn write_summary(
    home: &Path,
    year: i32,
    rows: &[(String, String, String, rust_decimal::Decimal)],
) -> Result<(), String> {
    let mut writer = WriterBuilder::new().from_writer(Vec::new());
    writer
        .write_record(SUMMARY_FIELDS)
        .map_err(|error| error.to_string())?;
    for (kind, category, currency, amount) in rows {
        let amount = amount.to_string();
        writer
            .write_record([
                kind.as_str(),
                category.as_str(),
                currency.as_str(),
                amount.as_str(),
            ])
            .map_err(|error| error.to_string())?;
    }
    let bytes = writer.into_inner().map_err(|error| error.to_string())?;
    atomic::write(&summary_path(home, year), &bytes)
}

pub fn load_group_snapshot(home: &Path, year: i32) -> Result<Option<Value>, String> {
    let path = groups_snapshot_path(home, year);
    if !path.exists() {
        return Ok(None);
    }
    serde_json::from_slice(&fs::read(path).map_err(|error| error.to_string())?)
        .map(Some)
        .map_err(|error| error.to_string())
}

pub fn write_group_snapshot_if_missing(
    home: &Path,
    year: i32,
    groups: &Value,
) -> Result<(), String> {
    let path = groups_snapshot_path(home, year);
    if !path.exists() {
        let bytes = serde_json::to_vec_pretty(groups).map_err(|error| error.to_string())?;
        atomic::write(&path, &bytes)?;
    }
    Ok(())
}

pub fn remove_summary(home: &Path, year: i32) -> Result<(), String> {
    let path = summary_path(home, year);
    if path.exists() {
        fs::remove_file(path).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        load_summary, load_transactions, save_transactions, state, summary_warnings,
        transactions_path, YearState,
    };
    use crate::domain::transaction::Transaction;
    use std::fs;

    fn transaction(date: &str, description: &str) -> Transaction {
        Transaction {
            date: date.into(),
            amount: "-2.00".into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: description.into(),
            category: "food".into(),
            notes: String::new(),
        }
    }

    #[test]
    fn transactions_keep_the_csv_header_order_and_are_date_sorted() {
        let temp = tempfile::tempdir().unwrap();
        save_transactions(
            temp.path(),
            2025,
            &[
                transaction("2025-02-01", "Later"),
                transaction("2025-01-02", "Earlier"),
            ],
        )
        .unwrap();
        let content = fs::read_to_string(transactions_path(temp.path(), 2025)).unwrap();
        assert!(content.starts_with("date,amount,currency,type,rawDescription,category,notes\n"));
        let loaded = load_transactions(temp.path(), 2025).unwrap();
        assert_eq!(loaded[0].date, "2025-01-02");
        assert_eq!(loaded[1].raw_description, "Later");
    }

    #[test]
    fn summary_loading_skips_bad_amounts_and_warnings_report_them() {
        let temp = tempfile::tempdir().unwrap();
        let directory = temp.path().join("data/2024");
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("summary.csv"),
            "type,category,currency,amount\nexpense,food,EUR,4.25\nincome,salary,EUR,broken\n",
        )
        .unwrap();

        assert_eq!(state(temp.path(), 2024), YearState::Summarized);
        let loaded = load_summary(temp.path(), 2024).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].amount, "4.25");
        assert_eq!(
            summary_warnings(temp.path(), 2024).unwrap(),
            vec!["line 3: invalid amount \"broken\" for category \"salary\""]
        );
    }
}
