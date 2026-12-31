use crate::{
    domain::{
        categories::YearCategories,
        groups::GroupMap,
        summary::HistoricalSummary,
        transaction::Transaction,
    },
    storage::atomic,
};
use csv::{ReaderBuilder, StringRecord, WriterBuilder};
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum YearState {
    Missing,
    Open,
    Legacy,
}

impl YearState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Missing => "missing",
            Self::Open => "open",
            Self::Legacy => "legacy",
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

pub fn categories_path(home: &Path, year: i32) -> PathBuf {
    year_dir(home, year).join("categories.json")
}

pub fn lock_path(home: &Path, year: i32) -> PathBuf {
    year_dir(home, year).join("locked")
}

pub fn state(home: &Path, year: i32) -> YearState {
    if transactions_path(home, year).exists() {
        YearState::Open
    } else if summary_path(home, year).exists() {
        YearState::Legacy
    } else {
        YearState::Missing
    }
}

pub fn is_locked(home: &Path, year: i32) -> bool {
    lock_path(home, year).exists()
}

pub fn lock(home: &Path, year: i32) -> Result<(), String> {
    atomic::write(&lock_path(home, year), &[])
}

pub fn unlock(home: &Path, year: i32) -> Result<(), String> {
    let path = lock_path(home, year);
    if path.exists() {
        fs::remove_file(path).map_err(|error| error.to_string())?;
    }
    Ok(())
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
    atomic::read(&transactions_path(home, year), parse_transactions).map(Option::unwrap_or_default)
}

fn parse_transactions(bytes: &[u8]) -> Result<Vec<Transaction>, String> {
    let mut reader = ReaderBuilder::new().from_reader(bytes);
    let headers = reader.headers().map_err(|error| error.to_string())?.clone();
    if let Some(field) = TRANSACTION_FIELDS
        .iter()
        .find(|field| !headers.iter().any(|header| header == **field))
    {
        return Err(format!("missing column {field}"));
    }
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
    atomic::read(&summary_path(home, year), parse_summary).map(Option::unwrap_or_default)
}

fn parse_summary(bytes: &[u8]) -> Result<Vec<SummaryRecord>, String> {
    let mut reader = ReaderBuilder::new().from_reader(bytes);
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
    let rows = read_summary(home, year)?;
    Ok(rows
        .iter()
        .enumerate()
        .filter(|(_, row)| rust_decimal::Decimal::from_str(&row.amount).is_err())
        .map(|(index, row)| {
            format!(
                "line {}: invalid amount {:?} for category {:?}",
                index + 2,
                row.amount,
                row.category
            )
        })
        .collect())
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

pub fn load_categories(home: &Path, year: i32) -> Result<YearCategories, String> {
    let categories = atomic::read(&categories_path(home, year), |bytes| {
        let categories: YearCategories =
            serde_json::from_slice(bytes).map_err(|error| error.to_string())?;
        categories.validate()?;
        Ok(categories)
    })?
    .unwrap_or_default();
    Ok(categories)
}

pub fn save_categories(home: &Path, year: i32, categories: &YearCategories) -> Result<(), String> {
    categories.validate()?;
    let mut bytes = serde_json::to_vec_pretty(categories).map_err(|error| error.to_string())?;
    bytes.push(b'\n');
    atomic::write(&categories_path(home, year), &bytes)
}

pub fn load_groups(home: &Path, year: i32) -> Result<GroupMap, String> {
    Ok(load_categories(home, year)?.expense_groups())
}

#[cfg(test)]
pub fn save_groups(home: &Path, year: i32, map: &GroupMap) -> Result<(), String> {
    let mut categories = load_categories(home, year)?;
    categories.set_expense_groups(map);
    save_categories(home, year, &categories)
}

#[cfg(test)]
mod tests {
    use super::{
        is_locked, load_groups, load_summary, load_transactions, lock, save_groups,
        save_transactions, state, summary_warnings, transactions_path, unlock, YearState,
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
    fn half_synced_transaction_files_are_errors_rather_than_partial_data() {
        let temp = tempfile::tempdir().unwrap();
        let path = transactions_path(temp.path(), 2025);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "").unwrap();
        assert!(load_transactions(temp.path(), 2025).is_err());
        fs::write(
            &path,
            "date,amount,currency,type,rawDescription,category,notes\n2025-01-01,-2",
        )
        .unwrap();
        assert!(load_transactions(temp.path(), 2025).is_err());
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

        assert_eq!(state(temp.path(), 2024), YearState::Legacy);
        let loaded = load_summary(temp.path(), 2024).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].amount, "4.25");
        assert_eq!(
            summary_warnings(temp.path(), 2024).unwrap(),
            vec!["line 3: invalid amount \"broken\" for category \"salary\""]
        );
    }

    #[test]
    fn transactions_take_precedence_over_summary_when_both_exist() {
        let temp = tempfile::tempdir().unwrap();
        let directory = temp.path().join("data/2024");
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("summary.csv"),
            "type,category,currency,amount\n",
        )
        .unwrap();
        save_transactions(temp.path(), 2024, &[transaction("2024-01-01", "Market")]).unwrap();
        assert_eq!(state(temp.path(), 2024), YearState::Open);
        assert_eq!(load_transactions(temp.path(), 2024).unwrap().len(), 1);
    }

    #[test]
    fn lock_marker_is_an_empty_file_and_unlock_is_idempotent() {
        let temp = tempfile::tempdir().unwrap();
        assert!(!is_locked(temp.path(), 2025));
        lock(temp.path(), 2025).unwrap();
        assert!(is_locked(temp.path(), 2025));
        assert!(fs::read(temp.path().join("data/2025/locked"))
            .unwrap()
            .is_empty());
        unlock(temp.path(), 2025).unwrap();
        unlock(temp.path(), 2025).unwrap();
        assert!(!is_locked(temp.path(), 2025));
    }

    #[test]
    fn category_file_is_per_year_and_missing_means_empty() {
        let temp = tempfile::tempdir().unwrap();
        assert!(load_groups(temp.path(), 2025).unwrap().is_empty());
        let map = [("rent".to_string(), "Housing".to_string())]
            .into_iter()
            .collect();
        save_groups(temp.path(), 2025, &map).unwrap();
        assert_eq!(load_groups(temp.path(), 2025).unwrap(), map);
        assert!(load_groups(temp.path(), 2024).unwrap().is_empty());
        let content = fs::read_to_string(temp.path().join("data/2025/categories.json")).unwrap();
        assert_eq!(
            content,
            "{\n  \"income\": {},\n  \"expense\": {\n    \"rent\": \"Housing\"\n  }\n}\n"
        );
    }
}
