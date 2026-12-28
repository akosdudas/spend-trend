use crate::{
    application::grouping,
    domain::{
        groups::{self, GroupEditor},
        profile::CategoryRule,
        rules, text,
        transaction::Transaction,
    },
    storage::{config as config_storage, years as year_storage},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyRuleResult {
    pub rows: Vec<Transaction>,
    pub rules: Vec<CategoryRule>,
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
    let mut existing = if save_rule {
        config_storage::load_rules(home, true)?
    } else {
        Vec::new()
    };
    if save_rule {
        existing.push(rule);
        config_storage::save_rules(home, &existing)?;
    }
    Ok(ApplyRuleResult {
        rows: updated_rows,
        rules: existing,
    })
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

pub fn load_group_editor(home: &Path, year: i32) -> Result<GroupEditor, String> {
    grouping::year_groups(home, year).map(|flat| groups::from_flat(&flat))
}

pub fn save_group_editor(
    home: &Path,
    year: i32,
    base: &Value,
    value: &Value,
) -> Result<GroupEditor, String> {
    if year_storage::is_locked(home, year) {
        return Err(format!("Year {year} is locked. Unlock it before editing."));
    }
    let flat = groups::to_flat(value)?;
    if grouping::year_groups(home, year)? != groups::to_flat(base)? {
        return Err(format!(
            "The {year} group map changed on disk, nothing was saved. The current version is listed under Current groups; save again to overwrite it."
        ));
    }
    year_storage::save_groups(home, year, &flat)?;
    Ok(groups::from_flat(&flat))
}

#[cfg(test)]
mod tests {
    use super::{count_rule_matches, load_group_editor, save_group_editor};
    use crate::{domain::transaction::Transaction, storage::years};
    use serde_json::json;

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
        years::save_groups(
            temp.path(),
            2024,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        let mut market = row("Market", "expense");
        market.category = "food".into();
        years::save_transactions(temp.path(), 2025, &[market]).unwrap();
        assert_eq!(
            load_group_editor(temp.path(), 2025).unwrap()["Groceries"],
            vec!["food"]
        );

        years::lock(temp.path(), 2025).unwrap();
        assert_eq!(
            save_group_editor(temp.path(), 2025, &json!({}), &json!({"Rest": ["food"]}))
                .unwrap_err(),
            "Year 2025 is locked. Unlock it before editing."
        );
        assert!(!years::groups_path(temp.path(), 2025).exists());

        years::unlock(temp.path(), 2025).unwrap();
        let edited = json!({"Rest": ["food"]});
        assert!(save_group_editor(temp.path(), 2025, &json!({}), &edited)
            .unwrap_err()
            .contains("changed on disk"));
        save_group_editor(temp.path(), 2025, &json!({"Groceries": ["food"]}), &edited).unwrap();
        assert_eq!(
            years::load_groups(temp.path(), 2025).unwrap()["food"],
            "Rest"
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
}
