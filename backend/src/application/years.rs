use crate::{
    application::grouping, domain::transaction::Transaction, storage::years as year_storage,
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
    pub locked: bool,
}

pub fn list_years(home: &Path) -> Result<Vec<YearInfo>, String> {
    year_storage::list_years(home).map(|years| {
        years
            .into_iter()
            .map(|year| YearInfo {
                year,
                state: year_storage::state(home, year).as_str().to_string(),
                locked: year_storage::is_locked(home, year),
            })
            .collect()
    })
}

pub fn reject_legacy(home: &Path, year: i32) -> Result<(), String> {
    if year_storage::state(home, year) == year_storage::YearState::Legacy {
        return Err(format!(
            "Year {year} is a legacy year stored as summary.csv. Its transactions cannot be changed in the app."
        ));
    }
    Ok(())
}

pub fn load_year(home: &Path, year: i32) -> Result<Vec<Transaction>, String> {
    if year_storage::state(home, year) == year_storage::YearState::Legacy {
        return Ok(Vec::new());
    }
    year_storage::load_transactions(home, year)
}

fn by_date(mut rows: Vec<Transaction>) -> Vec<Transaction> {
    rows.sort_by(|left, right| left.date.cmp(&right.date));
    rows
}

pub fn save_year(
    home: &Path,
    year: i32,
    base: &[Transaction],
    rows: Vec<Transaction>,
) -> Result<(), String> {
    reject_legacy(home, year)?;
    if year_storage::is_locked(home, year) {
        return Err(format!("Year {year} is locked. Unlock it before editing."));
    }
    if by_date(year_storage::load_transactions(home, year)?) != by_date(base.to_vec()) {
        return Err(format!(
            "{year} transactions changed on disk since they were loaded. Nothing was saved."
        ));
    }

    let mut by_year: HashMap<i32, Vec<Transaction>> = HashMap::new();
    for row in rows {
        let target = NaiveDate::parse_from_str(&row.date, "%Y-%m-%d")
            .map_err(|error| error.to_string())?
            .year();
        by_year.entry(target).or_default().push(row);
    }
    let current = by_year.remove(&year).unwrap_or_default();
    let mut writes = Vec::new();
    for (target, mut moved) in by_year {
        reject_legacy(home, target)?;
        if year_storage::is_locked(home, target) {
            return Err(format!(
                "Year {target} is locked. Unlock it before moving this transaction."
            ));
        }
        let mut existing = year_storage::load_transactions(home, target)?;
        existing.append(&mut moved);
        writes.push((target, existing));
    }
    writes.push((year, current));

    let mut prepared = Vec::new();
    for (target, rows) in writes {
        let used = grouping::transaction_categories(&rows);
        let groups = grouping::prepare_inherited(home, target, &used)?;
        prepared.push((target, rows, groups));
    }
    for (target, rows, groups) in prepared {
        year_storage::save_transactions(home, target, &rows)?;
        grouping::write_prepared(home, target, groups)?;
    }
    Ok(())
}

pub fn lock_year(home: &Path, year: i32) -> Result<(), String> {
    if year_storage::state(home, year) == year_storage::YearState::Missing {
        return Err(format!("Year {year} has no data to lock."));
    }
    if year_storage::is_locked(home, year) {
        return Err(format!("Year {year} is already locked."));
    }
    grouping::persist_inherited(home, year, &grouping::stored_categories(home, year)?)?;
    year_storage::lock(home, year)
}

pub fn unlock_year(home: &Path, year: i32) -> Result<(), String> {
    year_storage::unlock(home, year)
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
    base: &[Transaction],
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
    save_year(home, year, base, updated.clone())?;
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::{load_year, lock_year, split_transaction, unlock_year, YearInfo};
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

    fn save_year(home: &std::path::Path, year: i32, rows: Vec<Transaction>) -> Result<(), String> {
        let base = year_storage::load_transactions(home, year)?;
        super::save_year(home, year, &base, rows)
    }

    #[test]
    fn save_refuses_to_overwrite_a_file_that_changed_since_it_was_loaded() {
        let temp = tempfile::tempdir().unwrap();
        let base = vec![transaction("2025-01-01", "-1")];
        let synced = vec![
            transaction("2025-01-01", "-1"),
            transaction("2025-01-02", "-2"),
        ];
        year_storage::save_transactions(temp.path(), 2025, &synced).unwrap();
        let error = super::save_year(temp.path(), 2025, &base, base.clone()).unwrap_err();
        assert!(error.contains("changed on disk"));
        assert_eq!(load_year(temp.path(), 2025).unwrap(), synced);
    }

    #[test]
    fn a_bad_groups_file_fails_the_save_before_transactions_are_written() {
        let temp = tempfile::tempdir().unwrap();
        let path = year_storage::groups_path(temp.path(), 2025);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "{ broken").unwrap();
        assert!(save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-1")]).is_err());
        assert!(!year_storage::transactions_path(temp.path(), 2025).exists());
    }

    fn legacy_year(home: &std::path::Path, year: i32) {
        let directory = home.join(format!("data/{year}"));
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("summary.csv"),
            "type,category,currency,amount\nexpense,food,EUR,2.50\n",
        )
        .unwrap();
    }

    #[test]
    fn save_moves_rows_between_open_years_and_rejects_legacy_targets_before_writing() {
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

        legacy_year(temp.path(), 2026);
        let rejected = save_year(temp.path(), 2024, vec![transaction("2026-03-01", "3")]);
        assert!(rejected.unwrap_err().contains("Year 2026 is a legacy year"));
        assert_eq!(load_year(temp.path(), 2025).unwrap().len(), 1);
        assert!(!year_storage::transactions_path(temp.path(), 2026).exists());
    }

    #[test]
    fn legacy_years_refuse_edits_and_read_no_transactions() {
        let temp = tempfile::tempdir().unwrap();
        legacy_year(temp.path(), 2024);
        assert!(save_year(temp.path(), 2024, vec![])
            .unwrap_err()
            .contains("Year 2024 is a legacy year"));
        assert!(!year_storage::transactions_path(temp.path(), 2024).exists());
        assert!(load_year(temp.path(), 2024).unwrap().is_empty());
    }

    #[test]
    fn a_year_with_transactions_and_summary_reads_its_transactions() {
        let temp = tempfile::tempdir().unwrap();
        legacy_year(temp.path(), 2025);
        year_storage::save_transactions(temp.path(), 2025, &[transaction("2025-01-01", "-2")])
            .unwrap();
        assert_eq!(load_year(temp.path(), 2025).unwrap().len(), 1);
    }

    #[test]
    fn lock_persists_inherited_groups_and_refuses_edits_without_writing() {
        let temp = tempfile::tempdir().unwrap();
        year_storage::save_groups(
            temp.path(),
            2024,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        year_storage::save_transactions(temp.path(), 2025, &[transaction("2025-01-01", "-2")])
            .unwrap();
        lock_year(temp.path(), 2025).unwrap();
        assert!(year_storage::is_locked(temp.path(), 2025));
        assert_eq!(
            year_storage::load_groups(temp.path(), 2025).unwrap()["food"],
            "Groceries"
        );
        assert!(lock_year(temp.path(), 2025)
            .unwrap_err()
            .contains("already locked"));

        let edited = vec![transaction("2025-01-01", "-9")];
        assert_eq!(
            save_year(temp.path(), 2025, edited).unwrap_err(),
            "Year 2025 is locked. Unlock it before editing."
        );
        assert_eq!(load_year(temp.path(), 2025).unwrap()[0].amount, "-2");

        year_storage::save_transactions(temp.path(), 2026, &[transaction("2026-01-01", "-1")])
            .unwrap();
        let moved = vec![
            transaction("2026-02-01", "-1"),
            transaction("2025-02-01", "-3"),
        ];
        assert!(save_year(temp.path(), 2026, moved).is_err());
        assert_eq!(load_year(temp.path(), 2026).unwrap().len(), 1);
        assert_eq!(load_year(temp.path(), 2025).unwrap().len(), 1);

        unlock_year(temp.path(), 2025).unwrap();
        assert!(!year_storage::is_locked(temp.path(), 2025));
        save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-9")]).unwrap();
        assert_eq!(load_year(temp.path(), 2025).unwrap()[0].amount, "-9");
    }

    #[test]
    fn moving_a_row_into_a_locked_year_is_refused_before_anything_is_written() {
        let temp = tempfile::tempdir().unwrap();
        year_storage::save_transactions(temp.path(), 2024, &[transaction("2024-02-01", "1")])
            .unwrap();
        year_storage::save_transactions(temp.path(), 2025, &[transaction("2025-02-01", "2")])
            .unwrap();
        lock_year(temp.path(), 2025).unwrap();
        let rejected = save_year(
            temp.path(),
            2024,
            vec![
                transaction("2024-02-01", "1"),
                transaction("2025-03-01", "5"),
            ],
        );
        assert_eq!(
            rejected.unwrap_err(),
            "Year 2025 is locked. Unlock it before moving this transaction."
        );
        assert_eq!(load_year(temp.path(), 2024).unwrap().len(), 1);
        assert_eq!(load_year(temp.path(), 2025).unwrap().len(), 1);
    }

    #[test]
    fn lock_requires_data_and_unlock_is_plain_marker_removal() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(
            lock_year(temp.path(), 2030).unwrap_err(),
            "Year 2030 has no data to lock."
        );
        legacy_year(temp.path(), 2024);
        lock_year(temp.path(), 2024).unwrap();
        assert!(year_storage::is_locked(temp.path(), 2024));
        assert_eq!(
            year_storage::state(temp.path(), 2024),
            year_storage::YearState::Legacy
        );
        unlock_year(temp.path(), 2024).unwrap();
        assert!(!year_storage::is_locked(temp.path(), 2024));
        let info: YearInfo = super::list_years(temp.path()).unwrap().remove(0);
        assert_eq!(
            (info.year, info.state.as_str(), info.locked),
            (2024, "legacy", false)
        );
    }

    #[test]
    fn save_persists_inherited_groups_of_the_edited_year() {
        let temp = tempfile::tempdir().unwrap();
        year_storage::save_groups(
            temp.path(),
            2024,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-2")]).unwrap();
        assert_eq!(
            year_storage::load_groups(temp.path(), 2025).unwrap()["food"],
            "Groceries"
        );
    }

    #[test]
    fn split_uses_two_decimal_places_without_binary_float_artifacts() {
        let temp = tempfile::tempdir().unwrap();
        let rows = vec![transaction("2025-01-01", "-10.00")];
        let updated =
            split_transaction(temp.path(), 2025, &[], rows, 0, "-3.33", "other".into()).unwrap();
        assert_eq!(updated[0].amount, "-6.67");
        assert_eq!(updated[1].amount, "-3.33");

        let rows = updated.clone();
        let err = split_transaction(
            temp.path(),
            2025,
            &updated,
            rows,
            0,
            "0.004",
            "other".into(),
        )
        .unwrap_err();
        assert_eq!(err, "Enter a nonzero split amount.");
    }
}
