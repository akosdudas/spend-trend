use crate::{
    application::{grouping, years as year_application},
    domain::{
        opposite_pairs,
        profile::{self, BankProfile, ImportError, SourceColumn},
        transaction::Transaction,
    },
    storage::{config, years},
};
use chrono::{Datelike, NaiveDate};
use serde::Serialize;
use std::{collections::BTreeMap, collections::HashMap, path::Path};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportDuplicateMatch {
    pub imported: Transaction,
    pub existing: Transaction,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportYear {
    pub year: i32,
    pub state: String,
    pub locked: bool,
    pub imported: usize,
    pub possible_duplicates: Vec<ImportDuplicateMatch>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub rows: Vec<Transaction>,
    pub source_columns: Vec<Vec<SourceColumn>>,
    pub parsed_columns: Vec<String>,
    pub errors: Vec<ImportError>,
    pub years: Vec<ImportYear>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OppositePairDetectionResult {
    pub rows: Vec<Transaction>,
    pub pairs: usize,
    pub pair_records: Vec<Option<Transaction>>,
}

pub fn import_csv(home: &Path, profile_name: &str, bytes: &[u8]) -> Result<ImportPreview, String> {
    let profiles = config::load_profiles(home)?;
    let profile = profiles
        .into_iter()
        .find(|profile| profile.name == profile_name)
        .ok_or("Unknown bank profile")?;
    let rules = config::load_rules(home, false)?;
    let parsed = profile::parse_csv(&profile, bytes, &rules)?;
    let years = target_years(home, &parsed.rows)?;
    Ok(ImportPreview {
        rows: parsed.rows,
        source_columns: parsed.source_columns,
        parsed_columns: parsed.parsed_columns,
        errors: parsed.errors,
        years,
    })
}

pub fn detect_opposite_pairs(
    home: &Path,
    staged: &[Transaction],
) -> Result<OppositePairDetectionResult, String> {
    let settings = config::load_settings(home)?;
    let enabled = match settings.get("autoSkipOppositePairs") {
        None => true,
        Some(serde_json::Value::Bool(enabled)) => *enabled,
        Some(_) => {
            return Err("Invalid settings: autoSkipOppositePairs must be a boolean.".into());
        }
    };
    let mut rows = staged.to_vec();
    let matches = if enabled {
        opposite_pairs::mark_opposite_pairs(&mut rows)?
    } else {
        Vec::new()
    };
    let mut pair_records = (0..staged.len()).map(|_| None).collect::<Vec<_>>();
    for pair in &matches {
        pair_records[pair.left] = Some(staged[pair.right].clone());
        pair_records[pair.right] = Some(staged[pair.left].clone());
    }
    let pairs = matches.len();
    Ok(OppositePairDetectionResult {
        rows,
        pairs,
        pair_records,
    })
}

pub fn test_profile(
    home: &Path,
    profile: &BankProfile,
    bytes: &[u8],
) -> Result<ImportPreview, String> {
    profile::validate_profiles(std::slice::from_ref(profile))?;
    let rules = config::load_rules(home, false)?;
    let parsed = profile::parse_csv(profile, bytes, &rules)?;
    Ok(ImportPreview {
        rows: parsed.rows,
        source_columns: parsed.source_columns,
        parsed_columns: parsed.parsed_columns,
        errors: parsed.errors,
        years: Vec::new(),
    })
}

pub fn suggest_profile(home: &Path, bytes: &[u8]) -> Result<Option<String>, String> {
    let profiles = config::load_profiles(home)?;
    Ok(profile::suggest_profile(&profiles, bytes))
}

// Exact matches are advisory only. Each imported row is counted once and paired with the first
// matching stored row so the dialog can show examples without deduplicating anything.
fn target_years(home: &Path, rows: &[Transaction]) -> Result<Vec<ImportYear>, String> {
    let mut by_year: BTreeMap<i32, Vec<&Transaction>> = BTreeMap::new();
    for row in rows.iter().filter(|row| row.kind != "skip") {
        let date =
            NaiveDate::parse_from_str(&row.date, "%Y-%m-%d").map_err(|error| error.to_string())?;
        by_year.entry(date.year()).or_default().push(row);
    }
    by_year
        .into_iter()
        .map(|(year, imported_rows)| {
            let stored_rows = years::load_transactions(home, year)?;
            let imported_count = imported_rows.len();
            let possible_duplicates = imported_rows
                .into_iter()
                .filter_map(|imported| {
                    stored_rows
                        .iter()
                        .find(|existing| imported.is_exact_import_match(existing))
                        .cloned()
                        .map(|existing| ImportDuplicateMatch {
                            imported: (*imported).clone(),
                            existing,
                        })
                })
                .collect();
            Ok(ImportYear {
                year,
                state: years::state(home, year).as_str().to_string(),
                locked: years::is_locked(home, year),
                imported: imported_count,
                possible_duplicates,
            })
        })
        .collect()
}

pub fn commit_rows(home: &Path, rows: Vec<Transaction>) -> Result<(), String> {
    year_application::validate_amounts(&rows)?;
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
        let used = grouping::expense_categories(&all);
        let income_used = grouping::income_categories(&all);
        let mut categories = years::load_categories(home, year)?;
        for category in &used {
            categories.expense.entry(category.clone()).or_insert(None);
        }
        for category in &income_used {
            categories.income.entry(category.clone()).or_insert(None);
        }
        let groups = grouping::resolve(home, year, categories.expense_groups(), &used)?;
        categories.set_expense_groups(&groups);
        prepared.push((year, all, categories));
    }
    for (year, all, categories) in prepared {
        years::save_categories(home, year, &categories)?;
        years::save_transactions(home, year, &all)?;
    }
    Ok(())
}

pub fn save_profiles(home: &Path, profiles: &[BankProfile]) -> Result<(), String> {
    profile::validate_profiles(profiles)?;
    config::save_profiles(home, profiles)
}

#[cfg(test)]
mod tests {
    use super::{commit_rows, detect_opposite_pairs, import_csv, test_profile};
    use crate::domain::transaction::Transaction;
    use crate::{
        domain::{
            profile::{BankProfile, CategoryRule, ImportError, SourceColumn},
            staged::{StagedDraft, StagedTransaction},
        },
        storage::{config, staged, years},
    };
    use chrono::NaiveDate;

    #[test]
    fn profile_test_parses_an_unsaved_draft_without_target_year_side_effects() {
        let temp = tempfile::tempdir().unwrap();
        let profile = BankProfile {
            name: "Draft bank".into(),
            default_currency: "EUR".into(),
            currency_column: None,
            delimiter: ";".into(),
            date_column: "Date".into(),
            date_format: "%Y-%m-%d".into(),
            amount_column: "Amount".into(),
            decimal_separator: ",".into(),
            description_columns: vec!["Description".into()],
        };

        let preview = test_profile(
            temp.path(),
            &profile,
            b"Date;Amount;Description\n2025-01-03;-12,50;Sample market\n2025-01-04;bad;Unknown\n",
        )
        .unwrap();

        assert_eq!(preview.rows.len(), 1);
        assert_eq!(preview.rows[0].amount, "-12.5");
        assert_eq!(preview.rows[0].raw_description, "Sample market");
        assert_eq!(preview.errors.len(), 1);
        assert!(preview.years.is_empty());
        let wire = serde_json::to_value(&preview).unwrap();
        assert!(wire.get("sourceColumns").is_some());
        assert!(wire.get("parsedColumns").is_some());
        assert!(wire.get("source_columns").is_none());
        assert!(wire.get("parsed_columns").is_none());
        assert!(config::load_profiles(temp.path()).unwrap().is_empty());
    }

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
        years::save_groups(
            temp.path(),
            2025,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        commit_rows(temp.path(), parsed.rows).unwrap();
        assert_eq!(
            years::load_transactions(temp.path(), 2025).unwrap()[0].amount,
            "-12.5"
        );
    }

    #[test]
    fn updated_global_expense_rule_applies_to_imports_dated_in_an_earlier_year() {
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
                category: Some("meals".into()),
            }],
        )
        .unwrap();

        let staged = import_csv(
            temp.path(),
            "Sample",
            b"Date;Amount;Description\n2018-02-03;-4,25;Market\n",
        )
        .unwrap();
        assert_eq!(staged.rows[0].category, "meals");
        commit_rows(temp.path(), staged.rows).unwrap();
        assert_eq!(
            years::load_transactions(temp.path(), 2018).unwrap()[0].category,
            "meals"
        );
    }

    #[test]
    fn import_of_a_sample_export_applies_saved_rules_to_its_rows() {
        let temp = tempfile::tempdir().unwrap();
        config::save_profiles(
            temp.path(),
            &[BankProfile {
                name: "Bank A".into(),
                default_currency: "EUR".into(),
                currency_column: None,
                delimiter: ";".into(),
                date_column: "EntryDate".into(),
                date_format: "%Y-%m-%d".into(),
                amount_column: "Amount EUR".into(),
                decimal_separator: ",".into(),
                description_columns: vec!["Description".into(), "Recipient/Payer".into()],
            }],
        )
        .unwrap();
        config::save_rules(
            temp.path(),
            &[CategoryRule {
                pattern: "sq*sample merchant".into(),
                kind: "expense".into(),
                category: Some("groceries".into()),
            }],
        )
        .unwrap();
        let sample = include_bytes!("../../../docs/specs/csv-samples/bank-a.csv");
        let parsed = import_csv(temp.path(), "Bank A", sample).unwrap();
        assert!(parsed.rows.iter().any(|row| row
            .raw_description
            .to_lowercase()
            .contains("sq*sample merchant")));
        assert!(parsed
            .rows
            .iter()
            .filter(|row| row
                .raw_description
                .to_lowercase()
                .contains("sq*sample merchant"))
            .all(|row| row.category == "groceries"));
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
    fn commit_rejects_unnormalized_manual_amounts_before_writing() {
        let temp = tempfile::tempdir().unwrap();
        let mut invalid = Transaction {
            date: "2025-01-01".into(),
            amount: "-1,25".into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: String::new(),
            category: String::new(),
            notes: String::new(),
        };
        let error = commit_rows(temp.path(), vec![invalid.clone()]).unwrap_err();
        assert!(error.contains("Use a period as the decimal separator"));
        assert!(!years::transactions_path(temp.path(), 2025).exists());

        invalid.amount = "-1.25".into();
        commit_rows(temp.path(), vec![invalid]).unwrap();
        assert_eq!(
            years::load_transactions(temp.path(), 2025).unwrap()[0].amount,
            "-1.25"
        );
    }

    #[test]
    fn commit_keeps_a_new_expense_category_unmapped_and_fills_it_from_an_earlier_year() {
        let temp = tempfile::tempdir().unwrap();
        let row = || Transaction {
            date: "2025-01-01".into(),
            amount: "-1".into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: String::new(),
            category: "trip".into(),
            notes: String::new(),
        };
        commit_rows(temp.path(), vec![row()]).unwrap();
        assert_eq!(
            years::load_transactions(temp.path(), 2025).unwrap().len(),
            1
        );
        assert!(!years::load_groups(temp.path(), 2025)
            .unwrap()
            .contains_key("trip"));

        let legacy = temp.path().join("data/2024");
        std::fs::create_dir_all(&legacy).unwrap();
        std::fs::write(
            legacy.join("summary.csv"),
            "type,category,currency,amount\nexpense,trip,EUR,25\n",
        )
        .unwrap();
        years::save_groups(
            temp.path(),
            2024,
            &[("trip".to_string(), "Travel".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        years::lock(temp.path(), 2024).unwrap();
        commit_rows(temp.path(), vec![row()]).unwrap();
        assert_eq!(
            years::load_groups(temp.path(), 2025).unwrap()["trip"],
            "Travel"
        );
    }

    #[test]
    fn target_years_report_exact_duplicates_and_legacy_or_locked_state() {
        let temp = tempfile::tempdir().unwrap();
        let row = |date: &str, kind: &str| Transaction {
            date: date.into(),
            amount: "-1".into(),
            currency: "EUR".into(),
            kind: kind.into(),
            raw_description: "Market".into(),
            category: String::new(),
            notes: String::new(),
        };
        years::save_transactions(
            temp.path(),
            2025,
            &[
                row("2025-01-05", "expense"),
                row("2025-01-05", "expense"),
                row("2025-03-20", "expense"),
            ],
        )
        .unwrap();
        years::lock(temp.path(), 2025).unwrap();
        std::fs::create_dir_all(temp.path().join("data/2024")).unwrap();
        std::fs::write(
            temp.path().join("data/2024/summary.csv"),
            "type,category,currency,amount\n",
        )
        .unwrap();

        let rows = vec![
            row("2025-01-01", "expense"),
            row("2025-01-10", "expense"),
            row("2025-01-05", "expense"),
            row("2025-01-05", "skip"),
            row("2024-06-01", "expense"),
            row("2027-01-01", "income"),
        ];
        let found = super::target_years(temp.path(), &rows).unwrap();
        let summary = |item: &super::ImportYear| {
            (
                item.year,
                item.state.clone(),
                item.locked,
                item.imported,
                item.possible_duplicates.len(),
            )
        };
        assert_eq!(
            found.iter().map(summary).collect::<Vec<_>>(),
            vec![
                (2024, "legacy".to_string(), false, 1, 0),
                (2025, "open".to_string(), true, 3, 1),
                (2027, "missing".to_string(), false, 1, 0),
            ]
        );
        assert_eq!(found[1].possible_duplicates[0].imported.date, "2025-01-05");
        assert_eq!(found[1].possible_duplicates[0].existing.date, "2025-01-05");

        let json = serde_json::to_value(&found[1]).unwrap();
        assert!(json.get("possibleDuplicates").is_some());
        assert!(json.get("possible_duplicates").is_none());
        assert_eq!(
            json["possibleDuplicates"][0]["imported"]["rawDescription"],
            "Market"
        );
        assert_eq!(
            json["possibleDuplicates"][0]["existing"]["date"],
            "2025-01-05"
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

    #[test]
    fn opposite_pair_detection_is_on_by_default_and_can_be_disabled() {
        let temp = tempfile::tempdir().unwrap();
        let staged = vec![
            Transaction {
                date: "2026-01-01".into(),
                amount: "-10".into(),
                currency: "EUR".into(),
                kind: "expense".into(),
                raw_description: "Payment".into(),
                category: "payment".into(),
                notes: String::new(),
            },
            Transaction {
                date: "2026-01-02".into(),
                amount: "10".into(),
                currency: "EUR".into(),
                kind: "expense".into(),
                raw_description: "Refund".into(),
                category: "refund".into(),
                notes: String::new(),
            },
        ];

        let enabled = detect_opposite_pairs(temp.path(), &staged).unwrap();
        assert_eq!(enabled.pairs, 1);
        assert!(enabled
            .rows
            .iter()
            .all(|row| row.kind == "skip" && row.category.is_empty()));
        let first_partner = enabled.pair_records[0].as_ref().unwrap();
        assert_eq!(first_partner.date, "2026-01-02");
        assert_eq!(first_partner.amount, "10");
        assert_eq!(first_partner.raw_description, "Refund");
        let second_partner = enabled.pair_records[1].as_ref().unwrap();
        assert_eq!(second_partner.date, "2026-01-01");
        assert_eq!(second_partner.amount, "-10");
        assert_eq!(second_partner.raw_description, "Payment");
        let wire = serde_json::to_value(&enabled).unwrap();
        assert_eq!(wire["pairs"], 1);
        assert_eq!(wire["pairRecords"][0]["rawDescription"], "Refund");
        assert_eq!(wire["pairRecords"][1]["rawDescription"], "Payment");

        config::save_settings(
            temp.path(),
            &serde_json::json!({"autoSkipOppositePairs": false}),
        )
        .unwrap();
        let disabled = detect_opposite_pairs(temp.path(), &staged).unwrap();
        assert_eq!(disabled.pairs, 0);
        assert!(disabled.rows.iter().all(|row| row.kind != "skip"));
        assert!(disabled.pair_records.iter().all(|record| record.is_none()));
    }

    #[test]
    fn opposite_pair_detection_rejects_a_non_boolean_setting() {
        let temp = tempfile::tempdir().unwrap();
        config::save_settings(
            temp.path(),
            &serde_json::json!({"autoSkipOppositePairs": "yes"}),
        )
        .unwrap();
        assert!(detect_opposite_pairs(temp.path(), &[])
            .unwrap_err()
            .contains("autoSkipOppositePairs must be a boolean"));
    }

    #[test]
    fn csv_import_pair_detection_and_commit_persists_only_unpaired_rows() {
        let temp = tempfile::tempdir().unwrap();
        let profile = |name: &str| BankProfile {
            name: name.into(),
            default_currency: "EUR".into(),
            currency_column: None,
            delimiter: ";".into(),
            date_column: "Date".into(),
            date_format: "%Y-%m-%d".into(),
            amount_column: "Amount".into(),
            decimal_separator: ",".into(),
            description_columns: vec!["Description".into()],
        };
        config::save_profiles(temp.path(), &[profile("Everyday"), profile("Savings")]).unwrap();

        let everyday = import_csv(
            temp.path(),
            "Everyday",
            b"Date;Amount;Description;Reference\n2027-01-01;-10,00;Card payment;A-1\n2027-01-02;-5,00;Market;M-1\n",
        )
        .unwrap();
        let savings = import_csv(
            temp.path(),
            "Savings",
            b"Date;Amount;Description;Reference\n2027-01-03;10,00;Refund;B-1\n",
        )
        .unwrap();
        let staged = [everyday.rows.clone(), savings.rows.clone()].concat();
        let detected = detect_opposite_pairs(temp.path(), &staged).unwrap();

        assert_eq!(detected.pairs, 1);
        assert_eq!(detected.rows[0].kind, "skip");
        assert_eq!(detected.rows[1].kind, "expense");
        assert_eq!(detected.rows[2].kind, "skip");
        assert_eq!(
            detected.pair_records[0].as_ref().unwrap().raw_description,
            "Refund"
        );
        assert_eq!(
            detected.pair_records[2].as_ref().unwrap().raw_description,
            "Card payment"
        );

        commit_rows(temp.path(), detected.rows).unwrap();

        let stored = years::load_transactions(temp.path(), 2027).unwrap();
        assert_eq!(stored.len(), 1);
        assert_eq!(stored[0].raw_description, "Market");
        assert_eq!(stored[0].amount, "-5");
        let csv = std::fs::read_to_string(years::transactions_path(temp.path(), 2027)).unwrap();
        assert!(!csv.contains("Card payment"));
        assert!(!csv.contains("Refund"));
        assert!(!csv.contains("sourceProfile"));
        assert!(!csv.contains("sourceDetails"));
        assert!(!csv.contains("oppositePair"));
    }

    #[test]
    fn staged_draft_survives_reload_and_selective_commits_keep_unselected_metadata() {
        let temp = tempfile::tempdir().unwrap();
        let profile = |name: &str| BankProfile {
            name: name.into(),
            default_currency: "EUR".into(),
            currency_column: None,
            delimiter: ";".into(),
            date_column: "Date".into(),
            date_format: "%Y-%m-%d".into(),
            amount_column: "Amount".into(),
            decimal_separator: ",".into(),
            description_columns: vec!["Description".into()],
        };
        config::save_profiles(temp.path(), &[profile("Everyday"), profile("Savings")]).unwrap();
        let everyday = import_csv(
            temp.path(),
            "Everyday",
            b"Date;Amount;Description;Reference\n2027-01-01;-10,00;Card payment;E-1\n2027-01-02;-5,00;Market;E-2\n2027-01-03;-20,00;Rent;E-3\n2027-01-04;bad;Broken;E-4\n",
        )
        .unwrap();
        let savings = import_csv(
            temp.path(),
            "Savings",
            b"Date;Amount;Description;Reference\n2027-01-03;10,00;Refund;S-1\n",
        )
        .unwrap();
        let staged_rows = [everyday.rows.clone(), savings.rows.clone()].concat();
        let detected = detect_opposite_pairs(temp.path(), &staged_rows).unwrap();
        let draft = StagedDraft {
            rows: detected
                .rows
                .iter()
                .enumerate()
                .map(|(index, row)| StagedTransaction {
                    transaction: row.clone(),
                    source_details: Some(vec![SourceColumn {
                        name: "Reference".into(),
                        value: format!("ref-{}", index + 1),
                    }]),
                    source_profile: Some(
                        if index < everyday.rows.len() {
                            "Everyday"
                        } else {
                            "Savings"
                        }
                        .into(),
                    ),
                    opposite_pair: detected.pair_records[index].clone(),
                })
                .collect(),
            parse_errors: everyday
                .errors
                .iter()
                .map(|error| ImportError {
                    line_number: error.line_number,
                    message: format!("everyday.csv: {}", error.message),
                })
                .collect(),
        };

        assert_eq!(detected.pairs, 1);
        assert_eq!(draft.rows.len(), 4);
        assert_eq!(draft.rows[0].transaction.kind, "skip");
        assert_eq!(draft.rows[3].transaction.kind, "skip");
        assert_eq!(draft.rows[0].opposite_pair.as_ref().unwrap().raw_description, "Refund");
        assert_eq!(draft.rows[3].opposite_pair.as_ref().unwrap().raw_description, "Card payment");
        assert_eq!(draft.parse_errors.len(), 1);

        staged::save(temp.path(), &draft).unwrap();
        assert!(
            !years::transactions_path(temp.path(), 2027).exists(),
            "saving the draft must not create or write a year file"
        );

        // Simulate an app restart: reload the draft from disk before selecting rows.
        let reloaded = staged::load(temp.path()).unwrap();
        assert_eq!(reloaded, draft);

        let first_selected = [0usize, 2usize];
        let selected_rows: Vec<_> = reloaded
            .rows
            .iter()
            .enumerate()
            .filter(|(index, _)| first_selected.contains(index))
            .map(|(_, row)| row.clone())
            .collect();
        let remaining_rows: Vec<_> = reloaded
            .rows
            .iter()
            .enumerate()
            .filter(|(index, _)| !first_selected.contains(index))
            .map(|(_, row)| row.clone())
            .collect();
        assert_eq!(
            selected_rows
                .iter()
                .map(|row| row.transaction.raw_description.as_str())
                .collect::<Vec<_>>(),
            vec!["Card payment", "Rent"]
        );
        assert_eq!(
            remaining_rows
                .iter()
                .map(|row| row.transaction.raw_description.as_str())
                .collect::<Vec<_>>(),
            vec!["Market", "Refund"]
        );

        commit_rows(
            temp.path(),
            selected_rows
                .iter()
                .map(|row| row.transaction.clone())
                .collect(),
        )
        .unwrap();
        let after_first_commit = StagedDraft {
            rows: remaining_rows,
            parse_errors: reloaded.parse_errors.clone(),
        };
        staged::save(temp.path(), &after_first_commit).unwrap();

        let stored_after_first = years::load_transactions(temp.path(), 2027).unwrap();
        assert_eq!(stored_after_first.len(), 1);
        assert_eq!(stored_after_first[0].raw_description, "Rent");
        assert_eq!(stored_after_first[0].kind, "expense");

        let after_first_reload = staged::load(temp.path()).unwrap();
        assert_eq!(after_first_reload, after_first_commit);
        assert_eq!(after_first_reload.rows[0].transaction.raw_description, "Market");
        assert_eq!(
            after_first_reload.rows[0].source_details.as_ref().unwrap()[0].value,
            "ref-2"
        );
        assert!(after_first_reload.rows[0].opposite_pair.is_none());
        assert_eq!(after_first_reload.rows[1].transaction.kind, "skip");
        assert_eq!(
            after_first_reload.rows[1].opposite_pair.as_ref().unwrap().raw_description,
            "Card payment"
        );
        assert_eq!(after_first_reload.parse_errors, draft.parse_errors);

        commit_rows(
            temp.path(),
            after_first_reload
                .rows
                .iter()
                .map(|row| row.transaction.clone())
                .collect(),
        )
        .unwrap();
        staged::clear(temp.path()).unwrap();

        assert_eq!(staged::load(temp.path()).unwrap(), StagedDraft::default());
        let stored = years::load_transactions(temp.path(), 2027).unwrap();
        assert_eq!(
            stored
                .iter()
                .map(|row| row.raw_description.as_str())
                .collect::<Vec<_>>(),
            vec!["Market", "Rent"]
        );
        assert!(stored.iter().all(|row| row.kind != "skip"));
        let csv = std::fs::read_to_string(years::transactions_path(temp.path(), 2027)).unwrap();
        assert!(!csv.contains("sourceProfile"));
        assert!(!csv.contains("sourceDetails"));
        assert!(!csv.contains("oppositePair"));
    }

    #[test]
    fn failed_commit_leaves_the_saved_staged_draft_unchanged() {
        let temp = tempfile::tempdir().unwrap();
        let existing = Transaction {
            date: "2027-01-01".into(),
            amount: "-1.00".into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: "Existing".into(),
            category: "Home".into(),
            notes: String::new(),
        };
        years::save_transactions(temp.path(), 2027, &[existing.clone()]).unwrap();
        years::lock(temp.path(), 2027).unwrap();
        let draft = StagedDraft {
            rows: vec![StagedTransaction {
                transaction: Transaction {
                    date: "2027-01-02".into(),
                    amount: "-2.00".into(),
                    currency: "EUR".into(),
                    kind: "expense".into(),
                    raw_description: "Locked target".into(),
                    category: "Food".into(),
                    notes: String::new(),
                },
                source_details: Some(vec![SourceColumn {
                    name: "Reference".into(),
                    value: "draft-1".into(),
                }]),
                source_profile: Some("Synthetic bank".into()),
                opposite_pair: None,
            }],
            parse_errors: vec![ImportError {
                line_number: 3,
                message: "Synthetic parse error".into(),
            }],
        };
        staged::save(temp.path(), &draft).unwrap();

        let error = commit_rows(temp.path(), vec![draft.rows[0].transaction.clone()]).unwrap_err();
        assert!(error.contains("Year 2027 is locked"));
        assert_eq!(staged::load(temp.path()).unwrap(), draft);
        assert_eq!(
            years::load_transactions(temp.path(), 2027).unwrap(),
            vec![existing]
        );
    }
}
