use crate::{
    application::grouping::GroupView,
    application::grouping::{self, GroupCatalog},
    domain::{
        groups::GroupAssignment, profile::CategoryRule, rules, text, transaction::Transaction,
    },
    storage::{config as config_storage, years as year_storage},
};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleSet {
    pub rules: Vec<CategoryRule>,
    pub revision: String,
    #[serde(default)]
    pub conflicting_patterns: Vec<String>,
}

impl RuleSet {
    pub fn new(rules: Vec<CategoryRule>, revision: String) -> Self {
        let conflicting_patterns = rules::conflicting_patterns(&rules);
        Self {
            rules,
            revision,
            conflicting_patterns,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyRuleResult {
    pub rows: Vec<Transaction>,
    pub rule_set: RuleSet,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleMatchCounts {
    pub staged: usize,
    pub committed: usize,
}

pub fn rule_pattern_suggestion(description: &str) -> String {
    text::normalize(description)
}

pub fn apply_rule_to_staged(
    home: &Path,
    rows: &[Transaction],
    pattern: &str,
    kind: &str,
    category: Option<String>,
    save_rule: bool,
    expected_revision: &str,
) -> Result<ApplyRuleResult, String> {
    let pattern = text::normalize(pattern);
    if pattern.is_empty() {
        return Err("Rule pattern cannot be empty.".into());
    }
    let rule = CategoryRule {
        pattern,
        kind: kind.to_string(),
        category: if kind == "skip" { None } else { category },
    };
    let updated_rows = rules::apply_selected_rule(rows, &rule)?;
    let (mut existing, revision) = config_storage::load_rules_snapshot(home, true)?;
    if save_rule && revision != expected_revision {
        return Err("Categorization rules changed on disk since they were loaded. Nothing was saved; restart the app to load the current rules, then try again.".into());
    }
    let mut revision = revision;
    if save_rule {
        existing.push(rule);
        revision = config_storage::save_rules_if_revision(home, &revision, &existing)?;
    }
    Ok(ApplyRuleResult {
        rows: updated_rows,
        rule_set: RuleSet::new(existing, revision),
    })
}

pub fn load_rule_set(home: &Path) -> Result<RuleSet, String> {
    let (rules, revision) = config_storage::load_rules_snapshot(home, true)?;
    Ok(RuleSet::new(rules, revision))
}

pub fn save_rule_set(
    home: &Path,
    rules: &[CategoryRule],
    expected_revision: &str,
) -> Result<RuleSet, String> {
    let revision = config_storage::save_rules_if_revision(home, expected_revision, rules)?;
    Ok(RuleSet::new(rules.to_vec(), revision))
}

pub fn delete_rule(home: &Path, index: usize, expected_revision: &str) -> Result<RuleSet, String> {
    let (rules, revision) =
        config_storage::delete_rule_if_revision(home, expected_revision, index)?;
    Ok(RuleSet::new(rules, revision))
}

pub fn count_rule_matches(
    home: &Path,
    year: i32,
    pattern: &str,
    staged: &[Transaction],
) -> Result<RuleMatchCounts, String> {
    let committed = year_storage::load_transactions(home, year)?;
    Ok(RuleMatchCounts {
        staged: rules::count_matches(pattern, staged),
        committed: rules::count_matches(pattern, &committed),
    })
}

pub fn load_group_editor(home: &Path, year: i32) -> Result<GroupView, String> {
    grouping::view(home, year)
}

pub fn assign_groups(
    home: &Path,
    year: i32,
    assignments: &[GroupAssignment],
    expected_categories: &crate::domain::categories::YearCategories,
    expected_catalog_revision: &str,
) -> Result<GroupView, String> {
    grouping::assign_groups(
        home,
        year,
        assignments,
        expected_categories,
        expected_catalog_revision,
    )
}

pub fn load_global_groups(home: &Path) -> Result<GroupCatalog, String> {
    grouping::global_catalog(home)
}

pub fn save_global_groups(
    home: &Path,
    names: &[String],
    expected_revision: &str,
) -> Result<GroupCatalog, String> {
    grouping::save_global_catalog(home, names, expected_revision)
}

pub fn group_suggestion(home: &Path, year: i32, category: &str) -> Result<Option<String>, String> {
    grouping::suggestion(home, year, category.trim())
}

pub fn remove_category(
    home: &Path,
    year: i32,
    kind: &str,
    category: &str,
    expected_categories: &crate::domain::categories::YearCategories,
) -> Result<GroupView, String> {
    grouping::remove_category(home, year, kind, category, expected_categories)
}

pub fn add_category(
    home: &Path,
    year: i32,
    kind: &str,
    category: &str,
    expected_categories: &crate::domain::categories::YearCategories,
) -> Result<GroupView, String> {
    grouping::add_category(home, year, kind, category, expected_categories)
}

pub fn copy_previous_categories(
    home: &Path,
    year: i32,
    expected_categories: &crate::domain::categories::YearCategories,
) -> Result<GroupView, String> {
    grouping::copy_from_previous(home, year, expected_categories)
}

#[cfg(test)]
mod tests {
    use super::{
        apply_rule_to_staged, assign_groups, count_rule_matches, delete_rule, load_group_editor,
        load_rule_set,
    };
    use crate::{
        domain::{groups::GroupAssignment, profile::CategoryRule, transaction::Transaction},
        storage::{config, years},
    };

    fn row(description: &str, kind: &str) -> Transaction {
        Transaction {
            date: "2025-01-01".into(),
            amount: "1".into(),
            currency: "EUR".into(),
            kind: kind.into(),
            raw_description: description.into(),
            category: String::new(),
            notes: String::new(),
        }
    }

    #[test]
    fn group_editor_follows_the_selected_year_and_refuses_locked_years_without_writing() {
        let temp = tempfile::tempdir().unwrap();
        let mut food = row("Market", "expense");
        food.category = "food".into();
        years::save_transactions(temp.path(), 2025, &[food]).unwrap();
        let view = load_group_editor(temp.path(), 2025).unwrap();
        assert_eq!(view.used, vec!["food"]);
        assert!(view.mapped.is_empty());

        years::lock(temp.path(), 2025).unwrap();
        let assignment = GroupAssignment {
            year: 2025,
            category: "food".into(),
            group: "Groceries".into(),
        };
        assert_eq!(
            assign_groups(
                temp.path(),
                2025,
                std::slice::from_ref(&assignment),
                &view.categories,
                &view.catalog_revision,
            )
            .unwrap_err(),
            "Year 2025 is locked. Unlock it before editing."
        );
        assert!(!years::categories_path(temp.path(), 2025).exists());

        years::unlock(temp.path(), 2025).unwrap();
        let saved = assign_groups(
            temp.path(),
            2025,
            &[assignment],
            &view.categories,
            &view.catalog_revision,
        )
        .unwrap();
        assert_eq!(saved.mapped["food"], "Groceries");
        assert_eq!(
            years::load_groups(temp.path(), 2025).unwrap()["food"],
            "Groceries"
        );
    }

    #[test]
    fn match_counts_share_normalization_and_include_skipped_committed_rows() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[
                row("Card   payment", "skip"),
                row("Card payment", "expense"),
            ],
        )
        .unwrap();
        let counts = count_rule_matches(
            temp.path(),
            2025,
            " card payment ",
            &[row("CARD payment", "skip")],
        )
        .unwrap();
        assert_eq!(counts.staged, 1);
        assert_eq!(counts.committed, 2);
    }

    #[test]
    fn rule_set_exposes_conflicts_with_the_camel_case_wire_name() {
        let temp = tempfile::tempdir().unwrap();
        config::save_rules(
            temp.path(),
            &[
                CategoryRule {
                    pattern: " Market ".into(),
                    kind: "expense".into(),
                    category: Some("food".into()),
                },
                CategoryRule {
                    pattern: "market".into(),
                    kind: "income".into(),
                    category: Some("refund".into()),
                },
            ],
        )
        .unwrap();

        let set = load_rule_set(temp.path()).unwrap();
        assert_eq!(set.conflicting_patterns, vec!["market"]);
        let json = serde_json::to_value(set).unwrap();
        assert_eq!(json["conflictingPatterns"], serde_json::json!(["market"]));
        assert!(json.get("conflicting_patterns").is_none());
    }

    #[test]
    fn make_a_rule_persists_with_revision_and_applies_it_to_staged_rows() {
        let temp = tempfile::tempdir().unwrap();
        let initial = load_rule_set(temp.path()).unwrap();
        let mut chargeback = row("Market chargeback", "income");
        chargeback.amount = "20".into();
        let result = apply_rule_to_staged(
            temp.path(),
            &[row("Market purchase", "expense"), chargeback],
            " Market ",
            "expense",
            Some("food".into()),
            true,
            &initial.revision,
        )
        .unwrap();
        assert!(result.rows.iter().all(|row| row.kind == "expense"));
        assert!(result.rows.iter().all(|row| row.category == "food"));
        assert_eq!(result.rows[1].amount, "20");
        assert_eq!(result.rule_set.rules.len(), 1);
        assert_eq!(result.rule_set.rules[0].pattern, "market");
        assert_ne!(result.rule_set.revision, initial.revision);
        assert_eq!(
            load_rule_set(temp.path()).unwrap().rules,
            result.rule_set.rules
        );
    }

    #[test]
    fn make_a_rule_refuses_a_stale_rule_file_without_returning_changed_staged_rows() {
        let temp = tempfile::tempdir().unwrap();
        let initial = load_rule_set(temp.path()).unwrap();
        let externally_saved = CategoryRule {
            pattern: "other".into(),
            kind: "expense".into(),
            category: Some("other".into()),
        };
        config::save_rules(temp.path(), &[externally_saved.clone()]).unwrap();
        let staged = vec![row("Market purchase", "expense")];

        let error = apply_rule_to_staged(
            temp.path(),
            &staged,
            "market",
            "expense",
            Some("food".into()),
            true,
            &initial.revision,
        )
        .unwrap_err();
        assert!(error.contains("changed on disk"));
        assert!(staged[0].category.is_empty());
        assert_eq!(
            config::load_rules(temp.path(), true).unwrap(),
            vec![externally_saved]
        );
    }

    #[test]
    fn save_and_delete_rule_use_revision_and_leave_transaction_rows_untouched() {
        let temp = tempfile::tempdir().unwrap();
        let initial = load_rule_set(temp.path()).unwrap();
        let rule = CategoryRule {
            pattern: "market".into(),
            kind: "expense".into(),
            category: Some("food".into()),
        };
        let saved = super::save_rule_set(temp.path(), &[rule], &initial.revision).unwrap();
        years::save_transactions(temp.path(), 2025, &[row("Market purchase", "expense")]).unwrap();
        let transaction_file = std::fs::read(years::transactions_path(temp.path(), 2025)).unwrap();

        let deleted = delete_rule(temp.path(), 0, &saved.revision).unwrap();
        assert!(deleted.rules.is_empty());
        assert!(deleted.revision != saved.revision);
        assert_eq!(
            std::fs::read(years::transactions_path(temp.path(), 2025)).unwrap(),
            transaction_file
        );
        assert!(delete_rule(temp.path(), 0, &saved.revision)
            .unwrap_err()
            .contains("changed on disk"));
        assert!(config::load_rules(temp.path(), true).unwrap().is_empty());
    }
}
