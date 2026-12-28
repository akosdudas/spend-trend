use crate::{
    application::{grouping, years as year_application},
    domain::{
        profile::{self, BankProfile, CategoryRule, ImportResult},
        transaction::Transaction,
    },
    storage::{config, years},
};
use chrono::{Datelike, NaiveDate};
use std::{collections::HashMap, path::Path};

pub fn import_csv(home: &Path, profile_name: &str, bytes: &[u8]) -> Result<ImportResult, String> {
    let profiles = config::load_profiles(home)?;
    let profile = profiles
        .into_iter()
        .find(|profile| profile.name == profile_name)
        .ok_or("Unknown bank profile")?;
    let rules = config::load_rules(home, false)?;
    profile::parse_csv(&profile, bytes, &rules)
}

pub fn commit_rows(home: &Path, rows: Vec<Transaction>) -> Result<(), String> {
    let mut by_year: HashMap<i32, Vec<Transaction>> = HashMap::new();
    for row in rows.into_iter().filter(|row| row.kind != "skip") {
        let year = NaiveDate::parse_from_str(&row.date, "%Y-%m-%d")
            .map_err(|error| error.to_string())?
            .year();
        by_year.entry(year).or_default().push(row);
    }
    for year in by_year.keys().copied() {
        year_application::reject_legacy(home, year)?;
        if years::is_locked(home, year) {
            return Err(format!(
                "Year {year} is locked. Unlock it before importing."
            ));
        }
    }
    let mut prepared = Vec::new();
    for (year, mut new_rows) in by_year {
        let mut all = years::load_transactions(home, year)?;
        all.append(&mut new_rows);
        let used = grouping::transaction_categories(&all);
        let groups = grouping::prepare_inherited(home, year, &used)?;
        prepared.push((year, all, groups));
    }
    for (year, all, groups) in prepared {
        years::save_transactions(home, year, &all)?;
        grouping::write_prepared(home, year, groups)?;
    }
    Ok(())
}

pub fn save_profiles(home: &Path, profiles: &[BankProfile]) -> Result<(), String> {
    config::save_profiles(home, profiles)
}

pub fn save_rules(home: &Path, rules: &[CategoryRule]) -> Result<(), String> {
    config::save_rules(home, rules)
}

#[cfg(test)]
mod tests {
    use super::{commit_rows, import_csv};
    use crate::domain::transaction::Transaction;
    use crate::{
        domain::profile::{BankProfile, CategoryRule},
        storage::{config, years},
    };
    use chrono::NaiveDate;

    #[test]
    fn import_reads_saved_profile_and_rules_then_commit_persists_rows() {
        let temp = tempfile::tempdir().unwrap();
        config::save_profiles(
            temp.path(),
            &[BankProfile {
                name: "Sample".into(),
                default_currency: "EUR".into(),
                currency_column: None,
                delimiter: ";".into(),
                date_column: "Date".into(),
                date_format: "%Y-%m-%d".into(),
                amount_column: "Amount".into(),
                decimal_separator: ",".into(),
                description_columns: vec!["Description".into()],
            }],
        )
        .unwrap();
        config::save_rules(
            temp.path(),
            &[CategoryRule {
                pattern: "market".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            }],
        )
        .unwrap();

        let parsed = import_csv(
            temp.path(),
            "Sample",
            b"Date;Amount;Description\n2025-01-01;-12,50;Market\n",
        )
        .unwrap();
        assert_eq!(parsed.rows[0].category, "food");
        commit_rows(temp.path(), parsed.rows).unwrap();
        assert_eq!(
            years::load_transactions(temp.path(), 2025).unwrap()[0].amount,
            "-12.5"
        );
    }

    #[test]
    fn commit_splits_rows_across_years_and_rejects_legacy_targets_before_writing() {
        let temp = tempfile::tempdir().unwrap();
        let row = |date: &str| Transaction {
            date: NaiveDate::parse_from_str(date, "%Y-%m-%d")
                .unwrap()
                .to_string(),
            amount: "1".into(),
            currency: "EUR".into(),
            kind: "income".into(),
            raw_description: String::new(),
            category: String::new(),
            notes: String::new(),
        };
        commit_rows(temp.path(), vec![row("2024-12-31"), row("2025-01-01")]).unwrap();
        assert_eq!(
            years::load_transactions(temp.path(), 2024).unwrap().len(),
            1
        );
        assert_eq!(
            years::load_transactions(temp.path(), 2025).unwrap().len(),
            1
        );

        std::fs::create_dir_all(temp.path().join("data/2026")).unwrap();
        std::fs::write(
            temp.path().join("data/2026/summary.csv"),
            "type,category,currency,amount\n",
        )
        .unwrap();
        let error =
            commit_rows(temp.path(), vec![row("2027-01-01"), row("2026-01-01")]).unwrap_err();
        assert!(error.contains("Year 2026 is a legacy year"));
        assert!(!years::transactions_path(temp.path(), 2027).exists());
    }

    #[test]
    fn commit_refuses_locked_years_before_writing_and_skips_are_ignored() {
        let temp = tempfile::tempdir().unwrap();
        let row = |date: &str, kind: &str| Transaction {
            date: date.into(),
            amount: "-1".into(),
            currency: "EUR".into(),
            kind: kind.into(),
            raw_description: String::new(),
            category: "food".into(),
            notes: String::new(),
        };
        years::save_transactions(temp.path(), 2025, &[row("2025-01-01", "expense")]).unwrap();
        years::lock(temp.path(), 2025).unwrap();
        let error = commit_rows(
            temp.path(),
            vec![row("2026-01-01", "expense"), row("2025-02-01", "expense")],
        )
        .unwrap_err();
        assert_eq!(error, "Year 2025 is locked. Unlock it before importing.");
        assert_eq!(
            years::load_transactions(temp.path(), 2025).unwrap().len(),
            1
        );
        assert!(!years::transactions_path(temp.path(), 2026).exists());

        commit_rows(temp.path(), vec![row("2025-03-01", "skip")]).unwrap();
        assert_eq!(
            years::load_transactions(temp.path(), 2025).unwrap().len(),
            1
        );
    }

    #[test]
    fn commit_persists_inherited_groups_into_the_committed_year() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(
            temp.path(),
            2024,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        commit_rows(
            temp.path(),
            vec![Transaction {
                date: "2025-01-01".into(),
                amount: "-1".into(),
                currency: "EUR".into(),
                kind: "expense".into(),
                raw_description: String::new(),
                category: "food".into(),
                notes: String::new(),
            }],
        )
        .unwrap();
        assert_eq!(
            years::load_groups(temp.path(), 2025).unwrap()["food"],
            "Groceries"
        );
    }

    #[test]
    fn import_rule_deserialization_error_has_no_load_command_prefix() {
        let temp = tempfile::tempdir().unwrap();
        config::save_profiles(
            temp.path(),
            &[BankProfile {
                name: "Sample".into(),
                default_currency: "EUR".into(),
                currency_column: None,
                delimiter: ";".into(),
                date_column: "Date".into(),
                date_format: "%Y-%m-%d".into(),
                amount_column: "Amount".into(),
                decimal_separator: ",".into(),
                description_columns: vec!["Description".into()],
            }],
        )
        .unwrap();
        config::write_json(
            temp.path(),
            "rules.json",
            &serde_json::json!([{"pattern":42,"type":"expense","category":"food"}]),
        )
        .unwrap();
        let error = import_csv(temp.path(), "Sample", b"Date;Amount;Description\n").unwrap_err();
        assert!(!error.starts_with("Invalid rules:"));
    }
}
