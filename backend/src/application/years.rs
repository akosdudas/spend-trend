use crate::{
    domain::{groups, summary, transaction::Transaction},
    storage::{config as config_storage, years as year_storage},
};
use chrono::{Datelike, NaiveDate};
use rust_decimal::Decimal;
use serde::Serialize;
use std::{collections::HashMap, path::Path, str::FromStr};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearInfo {
    pub year: i32,
    pub state: String,
}

pub fn list_years(home: &Path) -> Result<Vec<YearInfo>, String> {
    year_storage::list_years(home).map(|years| {
        years
            .into_iter()
            .map(|year| YearInfo {
                year,
                state: year_storage::state(home, year).as_str().to_string(),
            })
            .collect()
    })
}

pub fn load_year(home: &Path, year: i32) -> Result<Vec<Transaction>, String> {
    if year_storage::state(home, year) == year_storage::YearState::Summarized {
        return Ok(Vec::new());
    }
    year_storage::load_transactions(home, year)
}

pub fn save_year(home: &Path, year: i32, rows: Vec<Transaction>) -> Result<(), String> {
    if year_storage::state(home, year) == year_storage::YearState::Summarized {
        return Err(format!("Year {year} is closed. Reopen it before editing."));
    }

    let mut by_year: HashMap<i32, Vec<Transaction>> = HashMap::new();
    for row in rows {
        let target = NaiveDate::parse_from_str(&row.date, "%Y-%m-%d")
            .map_err(|error| error.to_string())?
            .year();
        by_year.entry(target).or_default().push(row);
    }
    for target in by_year.keys() {
        if *target != year
            && year_storage::state(home, *target) == year_storage::YearState::Summarized
        {
            return Err(format!(
                "Year {target} is closed. Reopen it before moving this transaction."
            ));
        }
    }
    let current = by_year.remove(&year).unwrap_or_default();
    for (target, mut moved) in by_year {
        let mut existing = year_storage::load_transactions(home, target)?;
        existing.append(&mut moved);
        year_storage::save_transactions(home, target, &existing)?;
    }
    year_storage::save_transactions(home, year, &current)
}

pub fn close_year(home: &Path, year: i32) -> Result<(), String> {
    match year_storage::state(home, year) {
        year_storage::YearState::Summarized => {
            return Err(format!("Year {year} is already closed."));
        }
        year_storage::YearState::Open => {}
        year_storage::YearState::Missing => {
            return Err(format!("Year {year} has no transaction file to close."));
        }
    }
    let rows = year_storage::load_transactions(home, year)?;
    let sums = summary::summarize(&rows)?;
    year_storage::write_summary(home, year, &sums)?;

    let group_value =
        config_storage::read_json(home, "category-groups.json", serde_json::json!({}))?;
    let groups = groups::to_flat(&group_value)?;
    year_storage::write_group_snapshot_if_missing(home, year, &groups::to_disk(&groups))
}

pub fn reopen_year(home: &Path, year: i32) -> Result<(), String> {
    year_storage::remove_summary(home, year)
}

pub fn load_summary(
    home: &Path,
    year: i32,
) -> Result<Vec<crate::domain::summary::HistoricalSummary>, String> {
    year_storage::load_summary(home, year)
}

pub fn summary_warnings(home: &Path, year: i32) -> Result<Vec<String>, String> {
    year_storage::summary_warnings(home, year)
}

pub fn split_transaction(
    home: &Path,
    year: i32,
    rows: Vec<Transaction>,
    row_index: usize,
    split_amount: &str,
    split_category: String,
) -> Result<Vec<Transaction>, String> {
    let original = rows
        .get(row_index)
        .ok_or_else(|| "The selected transaction no longer exists.".to_string())?;
    let split = Decimal::from_str(split_amount.trim())
        .map_err(|_| "Enter a nonzero split amount.".to_string())?
        .round_dp(2);
    if split.is_zero() {
        return Err("Enter a nonzero split amount.".into());
    }
    let original_amount = Decimal::from_str(&original.amount)
        .map_err(|error| format!("Invalid transaction amount: {error}"))?;
    let remainder = (original_amount - split).round_dp(2);
    let split_row = Transaction {
        date: original.date.clone(),
        amount: format!("{split:.2}"),
        currency: original.currency.clone(),
        kind: original.kind.clone(),
        raw_description: String::new(),
        category: split_category,
        notes: String::new(),
    };
    let mut updated = rows;
    updated[row_index].amount = format!("{remainder:.2}");
    updated.push(split_row);
    save_year(home, year, updated.clone())?;
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::{close_year, load_year, save_year, split_transaction};
    use crate::{domain::transaction::Transaction, storage::years as year_storage};
    use std::fs;

    fn transaction(date: &str, amount: &str) -> Transaction {
        Transaction {
            date: date.into(),
            amount: amount.into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: "Market".into(),
            category: "food".into(),
            notes: String::new(),
        }
    }

    #[test]
    fn save_moves_rows_between_open_years_and_rejects_closed_targets_before_writing() {
        let temp = tempfile::tempdir().unwrap();
        year_storage::save_transactions(temp.path(), 2024, &[transaction("2024-02-01", "1")])
            .unwrap();
        let rows = vec![transaction("2025-01-01", "2")];
        save_year(temp.path(), 2024, rows.clone()).unwrap();
        assert_eq!(
            load_year(temp.path(), 2024).unwrap(),
            Vec::<Transaction>::new()
        );
        assert_eq!(load_year(temp.path(), 2025).unwrap(), rows);

        year_storage::write_summary(temp.path(), 2026, &[]).unwrap();
        let rejected = save_year(temp.path(), 2024, vec![transaction("2026-03-01", "3")]);
        assert!(rejected.unwrap_err().contains("Year 2026 is closed"));
        assert!(load_year(temp.path(), 2025).unwrap().len() == 1);
    }

    #[test]
    fn close_and_reopen_preserve_snapshot_and_summary_file_contract() {
        let temp = tempfile::tempdir().unwrap();
        year_storage::save_transactions(temp.path(), 2025, &[transaction("2025-01-01", "-2.50")])
            .unwrap();
        fs::create_dir_all(temp.path().join("config")).unwrap();
        fs::write(
            temp.path().join("config/category-groups.json"),
            r#"{"Food":["food"]}"#,
        )
        .unwrap();
        close_year(temp.path(), 2025).unwrap();
        let summary = fs::read_to_string(year_storage::summary_path(temp.path(), 2025)).unwrap();
        assert_eq!(
            summary,
            "type,category,currency,amount\nexpense,food,EUR,2.50\n"
        );
        let snapshot = fs::read(year_storage::groups_snapshot_path(temp.path(), 2025)).unwrap();
        assert!(!snapshot.ends_with(b"\n"));
        super::reopen_year(temp.path(), 2025).unwrap();
        assert!(year_storage::groups_snapshot_path(temp.path(), 2025).exists());
        assert_eq!(
            year_storage::state(temp.path(), 2025),
            year_storage::YearState::Open
        );
    }

    #[test]
    fn split_uses_two_decimal_places_without_binary_float_artifacts() {
        let temp = tempfile::tempdir().unwrap();
        let rows = vec![transaction("2025-01-01", "-10.00")];
        let updated =
            split_transaction(temp.path(), 2025, rows, 0, "-3.33", "other".into()).unwrap();
        assert_eq!(updated[0].amount, "-6.67");
        assert_eq!(updated[1].amount, "-3.33");

        let rows = updated;
        let err =
            split_transaction(temp.path(), 2025, rows, 0, "0.004", "other".into()).unwrap_err();
        assert_eq!(err, "Enter a nonzero split amount.");
    }
}
