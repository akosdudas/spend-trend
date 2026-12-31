use crate::{
    application::grouping,
    domain::{profile::CategoryRule, transaction::Transaction},
    storage::years as year_storage,
};
use chrono::{Datelike, NaiveDate};
use rust_decimal::Decimal;
use serde::Serialize;
use std::{path::Path, str::FromStr};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearInfo {
    pub year: i32,
    pub state: String,
    pub locked: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitPreview {
    pub split_amount: String,
    pub remaining_amount: String,
}

pub fn preview_split_amount(
    original_amount: &str,
    split_amount: &str,
) -> Result<SplitPreview, String> {
    let original = Decimal::from_str(original_amount)
        .map_err(|error| format!("Invalid transaction amount: {error}"))?;
    let split_input = split_amount.trim();
    let split_input = if split_input.matches(',').count() == 1 && !split_input.contains('.') {
        split_input.replace(',', ".")
    } else {
        split_input.to_string()
    };
    let split = Decimal::from_str(&split_input)
        .map_err(|_| "Enter a positive split amount.".to_string())?
        .round_dp(2);
    if split <= Decimal::ZERO {
        return Err("Enter a positive split amount.".into());
    }
    if split > original.abs() {
        return Err("The split amount cannot exceed the original amount.".into());
    }
    let signed_split = if original.is_sign_negative() {
        -split
    } else {
        split
    };
    let remainder = (original - signed_split).round_dp(2);
    Ok(SplitPreview {
        split_amount: format!("{signed_split:.2}"),
        remaining_amount: format!("{remainder:.2}"),
    })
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
    validate_amounts(&rows)?;
    for row in &rows {
        if row_year(&row.date)? != year {
            return Err(format!(
                "{} is outside {year}. Dates cannot be changed; delete the row and add it in its year.",
                row.date
            ));
        }
    }
    let used = grouping::expense_categories(&rows);
    let income_used = grouping::income_categories(&rows);
    let mut categories = year_storage::load_categories(home, year)?;
    for category in &used {
        categories.expense.entry(category.clone()).or_insert(None);
    }
    for category in &income_used {
        categories.income.entry(category.clone()).or_insert(None);
    }
    let groups = grouping::resolve(home, year, categories.expense_groups(), &used)?;
    categories.set_expense_groups(&groups);
    year_storage::save_categories(home, year, &categories)?;
    year_storage::save_transactions(home, year, &rows)
}

pub(crate) fn validate_amounts(rows: &[Transaction]) -> Result<(), String> {
    for row in rows.iter().filter(|row| row.kind != "skip") {
        Decimal::from_str(&row.amount).map_err(|_| {
            format!(
                "Invalid amount '{}'. Use a period as the decimal separator when saving.",
                row.amount
            )
        })?;
    }
    Ok(())
}

fn row_year(date: &str) -> Result<i32, String> {
    NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map(|value| value.year())
        .map_err(|error| error.to_string())
}

pub fn lock_year(home: &Path, year: i32) -> Result<(), String> {
    if year_storage::state(home, year) == year_storage::YearState::Missing {
        return Err(format!("Year {year} has no data to lock."));
    }
    if year_storage::is_locked(home, year) {
        return Err(format!("Year {year} is already locked."));
    }
    grouping::ensure_complete(home, year)?;
    year_storage::lock(home, year)
}

pub fn unlock_year(home: &Path, year: i32) -> Result<(), String> {
    year_storage::unlock(home, year)
}

pub fn rename_category(
    home: &Path,
    year: i32,
    kind: &str,
    from: &str,
    to: &str,
    update_matching_rules: bool,
    base_rows: &[Transaction],
    base_categories: &crate::domain::categories::YearCategories,
    base_rules: &[CategoryRule],
    base_rules_revision: &str,
) -> Result<crate::application::config::RuleSet, String> {
    reject_legacy(home, year)?;
    if year_storage::is_locked(home, year) {
        return Err(format!("Year {year} is locked. Unlock it before editing."));
    }
    if kind != "income" && kind != "expense" {
        return Err("Choose Income or Expense as the category type.".into());
    }
    let (from, to) = (from.trim(), to.trim());
    if to.is_empty() {
        return Err("A category name cannot be empty.".into());
    }
    if from == to {
        return Ok(crate::application::config::RuleSet::new(
            base_rules.to_vec(),
            base_rules_revision.to_string(),
        ));
    }
    let mut rows = year_storage::load_transactions(home, year)?;
    if by_date(rows.clone()) != by_date(base_rows.to_vec()) {
        return Err(format!("Year {year} transactions changed on disk since they were loaded. Nothing was saved; reload and try again."));
    }
    let mut renamed = 0;
    for row in rows
        .iter_mut()
        .filter(|row| row.kind == kind && row.category.trim() == from)
    {
        row.category = to.to_string();
        renamed += 1;
    }
    let mut categories = year_storage::load_categories(home, year)?;
    if &categories != base_categories {
        return Err(format!("Year {year} categories changed on disk since they were loaded. Nothing was saved; reload and try again."));
    }
    let catalog = if kind == "income" {
        &mut categories.income
    } else {
        &mut categories.expense
    };
    let old_value = catalog.remove(from);
    if renamed == 0 && old_value.is_none() {
        return Err(format!("{from} is not used in {year}."));
    }
    if let Some(old_value) = old_value {
        catalog.entry(to.to_string()).or_insert(old_value);
    } else if renamed > 0 {
        catalog.entry(to.to_string()).or_insert(None);
    }
    let (mut rules, revision) = crate::storage::config::load_rules_snapshot(home, true)?;
    if rules != base_rules || revision != base_rules_revision {
        return Err("Categorization rules changed on disk since they were loaded. Nothing was saved; restart the app to load the current rules, then try again.".into());
    }
    let mut revision = revision;
    let mut updated_rules = false;
    if update_matching_rules {
        for rule in rules
            .iter_mut()
            .filter(|rule| rule.kind == kind && rule.category.as_deref() == Some(from))
        {
            rule.category = Some(to.to_string());
            updated_rules = true;
        }
    }

    if updated_rules {
        revision = crate::storage::config::save_rules_if_revision(home, &revision, &rules)?;
    }
    year_storage::save_categories(home, year, &categories)?;
    year_storage::save_transactions(home, year, &rows)?;
    Ok(crate::application::config::RuleSet::new(rules, revision))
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
    let preview = preview_split_amount(&original.amount, split_amount)?;
    let split_row = Transaction {
        date: original.date.clone(),
        amount: preview.split_amount,
        currency: original.currency.clone(),
        kind: original.kind.clone(),
        raw_description: original.raw_description.clone(),
        category: split_category,
        notes: String::new(),
    };
    let mut updated = rows;
    updated[row_index].amount = preview.remaining_amount;
    updated.push(split_row);
    save_year(home, year, base, updated.clone())?;
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::{load_year, lock_year, split_transaction, unlock_year, YearInfo};
    use crate::{
        domain::{profile::CategoryRule, transaction::Transaction},
        storage::{config, years as year_storage},
    };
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

    // Test saves give every expense category a group, as the app would after the user sets them.
    fn save_year(home: &std::path::Path, year: i32, rows: Vec<Transaction>) -> Result<(), String> {
        let base = year_storage::load_transactions(home, year)?;
        let mut groups = year_storage::load_groups(home, year)?;
        for row in rows
            .iter()
            .filter(|row| row.kind == "expense" && !row.category.is_empty())
        {
            groups
                .entry(row.category.clone())
                .or_insert_with(|| "Group".into());
        }
        year_storage::save_groups(home, year, &groups)?;
        super::save_year(home, year, &base, rows)
    }

    fn rename(
        home: &std::path::Path,
        year: i32,
        from: &str,
        to: &str,
        update_rules: bool,
    ) -> Result<crate::application::config::RuleSet, String> {
        let rows = year_storage::load_transactions(home, year)?;
        let categories = year_storage::load_categories(home, year)?;
        let (rules, revision) = config::load_rules_snapshot(home, true)?;
        super::rename_category(
            home,
            year,
            "expense",
            from,
            to,
            update_rules,
            &rows,
            &categories,
            &rules,
            &revision,
        )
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
    fn a_bad_categories_file_fails_the_save_before_transactions_are_written() {
        let temp = tempfile::tempdir().unwrap();
        let path = year_storage::categories_path(temp.path(), 2025);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "{ broken").unwrap();
        assert!(save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-1")]).is_err());
        assert!(!year_storage::transactions_path(temp.path(), 2025).exists());
    }

    #[test]
    fn save_keeps_a_category_without_a_group_unmapped() {
        let temp = tempfile::tempdir().unwrap();
        let rows = vec![transaction("2025-01-01", "-1")];
        let base = Vec::new();
        super::save_year(temp.path(), 2025, &base, rows).unwrap();
        assert_eq!(load_year(temp.path(), 2025).unwrap()[0].category, "food");
        assert!(!year_storage::load_groups(temp.path(), 2025)
            .unwrap()
            .contains_key("food"));
    }

    #[test]
    fn save_refuses_rows_dated_outside_the_year() {
        let temp = tempfile::tempdir().unwrap();
        let error =
            save_year(temp.path(), 2025, vec![transaction("2026-01-01", "-1")]).unwrap_err();
        assert!(error.contains("2026-01-01 is outside 2025"));
        assert!(!year_storage::transactions_path(temp.path(), 2025).exists());
    }

    #[test]
    fn save_requires_manually_entered_amounts_to_be_normalized_before_persisting() {
        let temp = tempfile::tempdir().unwrap();
        let error = super::save_year(
            temp.path(),
            2025,
            &[],
            vec![transaction("2025-01-01", "-1,25")],
        )
        .unwrap_err();
        assert!(error.contains("Use a period as the decimal separator"));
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
    fn saving_an_empty_year_creates_an_open_year_with_an_empty_transaction_file() {
        let temp = tempfile::tempdir().unwrap();
        super::save_year(temp.path(), 2027, &[], vec![]).unwrap();

        assert_eq!(year_storage::list_years(temp.path()).unwrap(), vec![2027]);
        assert_eq!(
            year_storage::state(temp.path(), 2027),
            year_storage::YearState::Open
        );
        assert!(load_year(temp.path(), 2027).unwrap().is_empty());
        assert_eq!(
            fs::read_to_string(year_storage::transactions_path(temp.path(), 2027)).unwrap(),
            "date,amount,currency,type,rawDescription,category,notes\n"
        );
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
    fn lock_requires_data_and_complete_groups_and_unlock_is_plain_marker_removal() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(
            lock_year(temp.path(), 2030).unwrap_err(),
            "Year 2030 has no data to lock."
        );
        year_storage::save_transactions(temp.path(), 2025, &[transaction("2025-01-01", "-2")])
            .unwrap();
        assert_eq!(
            lock_year(temp.path(), 2025).unwrap_err(),
            "Give food a group in the 2025 categories before locking the year."
        );
        year_storage::save_groups(
            temp.path(),
            2025,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        lock_year(temp.path(), 2025).unwrap();
        assert!(year_storage::is_locked(temp.path(), 2025));
        assert!(lock_year(temp.path(), 2025)
            .unwrap_err()
            .contains("already locked"));
        unlock_year(temp.path(), 2025).unwrap();
        assert!(!year_storage::is_locked(temp.path(), 2025));
    }

    #[test]
    fn locked_years_refuse_edits_without_writing() {
        let temp = tempfile::tempdir().unwrap();
        save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-2")]).unwrap();
        lock_year(temp.path(), 2025).unwrap();
        assert_eq!(
            save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-9")]).unwrap_err(),
            "Year 2025 is locked. Unlock it before editing."
        );
        assert_eq!(load_year(temp.path(), 2025).unwrap()[0].amount, "-2");
        assert!(rename(temp.path(), 2025, "food", "meals", false)
            .unwrap_err()
            .contains("locked"));

        unlock_year(temp.path(), 2025).unwrap();
        save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-9")]).unwrap();
        assert_eq!(load_year(temp.path(), 2025).unwrap()[0].amount, "-9");
    }

    #[test]
    fn renaming_a_category_rewrites_its_rows_and_group_in_that_year_only() {
        let temp = tempfile::tempdir().unwrap();
        save_year(temp.path(), 2024, vec![transaction("2024-01-01", "-1")]).unwrap();
        save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-2")]).unwrap();
        rename(temp.path(), 2025, " food ", "meals", false).unwrap();
        assert_eq!(load_year(temp.path(), 2025).unwrap()[0].category, "meals");
        assert_eq!(
            year_storage::load_groups(temp.path(), 2025).unwrap()["meals"],
            "Group"
        );
        assert_eq!(load_year(temp.path(), 2024).unwrap()[0].category, "food");
        assert!(!year_storage::load_groups(temp.path(), 2025)
            .unwrap()
            .contains_key("food"));
        assert!(rename(temp.path(), 2025, "fuel", "x", false)
            .unwrap_err()
            .contains("fuel is not used in 2025"));
    }

    #[test]
    fn renaming_into_an_existing_category_merges_and_keeps_its_group() {
        let temp = tempfile::tempdir().unwrap();
        let mut fuel = transaction("2025-01-02", "-3");
        fuel.category = "fuel".into();
        year_storage::save_transactions(
            temp.path(),
            2025,
            &[transaction("2025-01-01", "-2"), fuel],
        )
        .unwrap();
        year_storage::save_groups(
            temp.path(),
            2025,
            &[
                ("food".to_string(), "Groceries".to_string()),
                ("fuel".to_string(), "Car".to_string()),
            ]
            .into_iter()
            .collect(),
        )
        .unwrap();
        rename(temp.path(), 2025, "fuel", "food", false).unwrap();
        assert!(load_year(temp.path(), 2025)
            .unwrap()
            .iter()
            .all(|row| row.category == "food"));
        assert_eq!(
            year_storage::load_groups(temp.path(), 2025).unwrap(),
            [("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect()
        );
    }

    #[test]
    fn rename_can_update_only_exact_expense_rule_targets_and_merge_keeps_target_group() {
        let temp = tempfile::tempdir().unwrap();
        let mut meal = transaction("2025-01-02", "-3");
        meal.category = "meals".into();
        year_storage::save_transactions(
            temp.path(),
            2025,
            &[transaction("2025-01-01", "-2"), meal],
        )
        .unwrap();
        year_storage::save_groups(
            temp.path(),
            2025,
            &[
                ("food".to_string(), "Old group".to_string()),
                ("meals".to_string(), "Target group".to_string()),
            ]
            .into_iter()
            .collect(),
        )
        .unwrap();
        let initial_rules = vec![
            CategoryRule {
                pattern: "market".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            },
            CategoryRule {
                pattern: "big market".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            },
            CategoryRule {
                pattern: "market".into(),
                kind: "income".into(),
                category: Some("food".into()),
            },
            CategoryRule {
                pattern: "market".into(),
                kind: "expense".into(),
                category: Some("food extra".into()),
            },
            CategoryRule {
                pattern: "transfer".into(),
                kind: "skip".into(),
                category: None,
            },
        ];
        config::save_rules(temp.path(), &initial_rules).unwrap();

        let after = rename(temp.path(), 2025, "food", "meals", true).unwrap();
        assert_eq!(after.rules[0].category.as_deref(), Some("meals"));
        assert_eq!(after.rules[1].category.as_deref(), Some("meals"));
        assert_eq!(after.rules[2], initial_rules[2]);
        assert_eq!(after.rules[3], initial_rules[3]);
        assert_eq!(after.rules[4], initial_rules[4]);
        assert_eq!(
            year_storage::load_groups(temp.path(), 2025).unwrap(),
            [("meals".to_string(), "Target group".to_string())]
                .into_iter()
                .collect()
        );
    }

    #[test]
    fn income_category_rename_is_type_scoped_and_can_update_income_rules() {
        let temp = tempfile::tempdir().unwrap();
        let mut salary = transaction("2025-01-01", "100");
        salary.kind = "income".into();
        salary.category = "Shared name".into();
        let mut expense = transaction("2025-01-02", "-10");
        expense.category = "Shared name".into();
        save_year(temp.path(), 2025, vec![salary, expense]).unwrap();

        let rules = vec![
            CategoryRule {
                pattern: "salary".into(),
                kind: "income".into(),
                category: Some("Shared name".into()),
            },
            CategoryRule {
                pattern: "shop".into(),
                kind: "expense".into(),
                category: Some("Shared name".into()),
            },
        ];
        config::save_rules(temp.path(), &rules).unwrap();
        let base_rows = year_storage::load_transactions(temp.path(), 2025).unwrap();
        let base_categories = year_storage::load_categories(temp.path(), 2025).unwrap();
        let (base_rules, revision) = config::load_rules_snapshot(temp.path(), true).unwrap();

        let updated = super::rename_category(
            temp.path(),
            2025,
            "income",
            "Shared name",
            "Pay",
            true,
            &base_rows,
            &base_categories,
            &base_rules,
            &revision,
        )
        .unwrap();

        assert_eq!(updated.rules[0].category.as_deref(), Some("Pay"));
        assert_eq!(updated.rules[1].category.as_deref(), Some("Shared name"));
        let rows = year_storage::load_transactions(temp.path(), 2025).unwrap();
        assert_eq!(
            rows.iter()
                .find(|row| row.kind == "income")
                .unwrap()
                .category,
            "Pay"
        );
        assert_eq!(
            rows.iter()
                .find(|row| row.kind == "expense")
                .unwrap()
                .category,
            "Shared name"
        );
        let categories = year_storage::load_categories(temp.path(), 2025).unwrap();
        assert!(categories.income.contains_key("Pay"));
        assert!(!categories.income.contains_key("Shared name"));
        assert!(categories.expense.contains_key("Shared name"));
    }

    #[test]
    fn keeping_rules_during_rename_leaves_global_targets_unchanged() {
        let temp = tempfile::tempdir().unwrap();
        save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-2")]).unwrap();
        let original = vec![CategoryRule {
            pattern: "market".into(),
            kind: "expense".into(),
            category: Some("food".into()),
        }];
        config::save_rules(temp.path(), &original).unwrap();

        let returned = rename(temp.path(), 2025, "food", "meals", false).unwrap();
        assert_eq!(returned.rules, original);
        assert_eq!(config::load_rules(temp.path(), true).unwrap(), original);
        assert_eq!(load_year(temp.path(), 2025).unwrap()[0].category, "meals");
    }

    #[test]
    fn rename_rechecks_rules_and_year_state_before_writing() {
        let temp = tempfile::tempdir().unwrap();
        save_year(temp.path(), 2025, vec![transaction("2025-01-01", "-2")]).unwrap();
        let base_rows = year_storage::load_transactions(temp.path(), 2025).unwrap();
        let base_categories = year_storage::load_categories(temp.path(), 2025).unwrap();
        let base_rules = vec![CategoryRule {
            pattern: "market".into(),
            kind: "expense".into(),
            category: Some("food".into()),
        }];
        config::save_rules(temp.path(), &base_rules).unwrap();
        let (_, base_rules_revision) = config::load_rules_snapshot(temp.path(), true).unwrap();
        let changed_rules = vec![CategoryRule {
            pattern: "market".into(),
            kind: "expense".into(),
            category: Some("groceries".into()),
        }];
        config::save_rules(temp.path(), &changed_rules).unwrap();

        let error = super::rename_category(
            temp.path(),
            2025,
            "expense",
            "food",
            "meals",
            true,
            &base_rows,
            &base_categories,
            &base_rules,
            &base_rules_revision,
        )
        .unwrap_err();
        assert!(error.contains("Categorization rules changed on disk"));
        assert_eq!(load_year(temp.path(), 2025).unwrap(), base_rows);
        assert_eq!(
            year_storage::load_categories(temp.path(), 2025).unwrap(),
            base_categories
        );
        assert_eq!(
            config::load_rules(temp.path(), true).unwrap(),
            changed_rules
        );
    }

    #[test]
    fn legacy_years_cannot_rename_categories() {
        let temp = tempfile::tempdir().unwrap();
        legacy_year(temp.path(), 2024);
        assert!(rename(temp.path(), 2024, "food", "meals", false)
            .unwrap_err()
            .contains("legacy"));
    }

    #[test]
    fn a_row_cannot_be_moved_to_another_year_by_a_save() {
        let temp = tempfile::tempdir().unwrap();
        save_year(temp.path(), 2025, vec![transaction("2025-02-01", "2")]).unwrap();
        assert!(save_year(temp.path(), 2025, vec![transaction("2024-02-01", "1")]).is_err());
        assert_eq!(load_year(temp.path(), 2025).unwrap().len(), 1);
    }

    #[test]
    fn split_previews_signed_rows_to_two_decimal_places_without_float_artifacts() {
        let temp = tempfile::tempdir().unwrap();
        let rows = vec![transaction("2025-01-01", "-10.00")];
        year_storage::save_groups(
            temp.path(),
            2025,
            &[
                ("food".to_string(), "Groceries".to_string()),
                ("other".to_string(), "Misc".to_string()),
            ]
            .into_iter()
            .collect(),
        )
        .unwrap();
        let preview = super::preview_split_amount("-10.00", "3.33").unwrap();
        assert_eq!(preview.remaining_amount, "-6.67");
        assert_eq!(preview.split_amount, "-3.33");
        assert_eq!(
            super::preview_split_amount("-10.00", "3,33")
                .unwrap()
                .split_amount,
            "-3.33"
        );
        assert!(super::preview_split_amount("-10.00", "3.3,3")
            .unwrap_err()
            .contains("positive split amount"));
        let updated =
            split_transaction(temp.path(), 2025, &[], rows, 0, "3.33", "other".into()).unwrap();
        assert_eq!(updated[0].amount, "-6.67");
        assert_eq!(updated[1].amount, "-3.33");
        assert_eq!(updated[1].raw_description, "Market");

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
        assert_eq!(err, "Enter a positive split amount.");
        assert!(super::preview_split_amount("-10", "10.01")
            .unwrap_err()
            .contains("cannot exceed"));
        assert_eq!(
            super::preview_split_amount("12", "2.5")
                .unwrap()
                .remaining_amount,
            "9.50"
        );
    }

    #[test]
    fn year_info_reports_state_and_lock() {
        let temp = tempfile::tempdir().unwrap();
        legacy_year(temp.path(), 2024);
        year_storage::lock(temp.path(), 2024).unwrap();
        let info: YearInfo = super::list_years(temp.path()).unwrap().remove(0);
        assert_eq!(
            (info.year, info.state.as_str(), info.locked),
            (2024, "legacy", true)
        );
    }
}
