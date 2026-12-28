use crate::{
    domain::{
        groups::{self, GroupEditor, GroupMap},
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

pub fn load_group_editor(home: &Path) -> Result<GroupEditor, String> {
    config_storage::load_groups(home).map(|flat| groups::from_flat(&flat))
}

pub fn save_group_editor(home: &Path, value: &Value) -> Result<GroupEditor, String> {
    let flat: GroupMap = groups::to_flat(value)?;
    config_storage::save_groups(home, &flat)?;
    Ok(groups::from_flat(&flat))
}

#[cfg(test)]
mod tests {
    use super::count_rule_matches;
    use crate::{domain::transaction::Transaction, storage::years};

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
