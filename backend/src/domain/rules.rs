use super::{profile::CategoryRule, text::normalize, transaction::Transaction};
use std::collections::{BTreeMap, BTreeSet};

pub fn matches_pattern(pattern: &str, description: &str) -> bool {
    let pattern = normalize(pattern);
    !pattern.is_empty() && normalize(description).contains(&pattern)
}

pub fn best_matching_rule<'a>(
    rules: &'a [CategoryRule],
    description: &str,
) -> Option<&'a CategoryRule> {
    let normalized_description = normalize(description);
    let mut best: Option<(&CategoryRule, usize)> = None;
    for rule in rules {
        let pattern = normalize(&rule.pattern);
        if pattern.is_empty() || !normalized_description.contains(&pattern) {
            continue;
        }
        if best
            .as_ref()
            .is_none_or(|(_, length)| pattern.len() > *length)
        {
            best = Some((rule, pattern.len()));
        }
    }
    best.map(|(rule, _)| rule)
}

pub fn apply_selected_rule(
    rows: &[Transaction],
    rule: &CategoryRule,
) -> Result<Vec<Transaction>, String> {
    rule.validate()?;
    let pattern = normalize(&rule.pattern);
    if pattern.is_empty() {
        return Err("Rule pattern cannot be empty.".into());
    }
    Ok(rows
        .iter()
        .map(|row| {
            if !matches_pattern(&pattern, &row.raw_description) {
                return row.clone();
            }
            let mut updated = row.clone();
            updated.kind = rule.kind.clone();
            updated.category = if rule.kind == "skip" {
                String::new()
            } else {
                rule.category.clone().unwrap_or_default()
            };
            updated
        })
        .collect())
}

pub fn count_matches(pattern: &str, rows: &[Transaction]) -> usize {
    let pattern = normalize(pattern);
    if pattern.is_empty() {
        return 0;
    }
    rows.iter()
        .filter(|row| matches_pattern(&pattern, &row.raw_description))
        .count()
}

pub fn conflicting_patterns(rules: &[CategoryRule]) -> Vec<String> {
    let mut outcomes_by_pattern: BTreeMap<String, BTreeSet<(String, Option<String>)>> =
        BTreeMap::new();
    for rule in rules {
        let pattern = normalize(&rule.pattern);
        if pattern.is_empty() {
            continue;
        }
        let category = if rule.kind == "skip" {
            None
        } else {
            Some(rule.category.clone().unwrap_or_default())
        };
        outcomes_by_pattern
            .entry(pattern)
            .or_default()
            .insert((rule.kind.clone(), category));
    }
    outcomes_by_pattern
        .into_iter()
        .filter(|(_, outcomes)| outcomes.len() > 1)
        .map(|(pattern, _)| pattern)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{
        apply_selected_rule, best_matching_rule, conflicting_patterns, count_matches,
        matches_pattern,
    };
    use crate::domain::{profile::CategoryRule, transaction::Transaction};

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
    fn import_rule_selection_uses_longest_normalized_substring() {
        let rules = vec![
            CategoryRule {
                pattern: "card".into(),
                kind: "expense".into(),
                category: Some("general".into()),
            },
            CategoryRule {
                pattern: " card  market ".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            },
        ];
        assert_eq!(
            best_matching_rule(&rules, "CARD   MARKET 8")
                .unwrap()
                .category
                .as_deref(),
            Some("food")
        );
    }

    #[test]
    fn matching_is_description_global_and_ties_keep_file_order() {
        let rules = vec![
            CategoryRule {
                pattern: "merchant market".into(),
                kind: "income".into(),
                category: Some("wages".into()),
            },
            CategoryRule {
                pattern: " merchant   market ".into(),
                kind: "expense".into(),
                category: Some("groceries".into()),
            },
            CategoryRule {
                pattern: "market".into(),
                kind: "skip".into(),
                category: None,
            },
        ];
        let matched = best_matching_rule(&rules, "Merchant market").unwrap();
        assert_eq!(matched.kind, "income");
        assert_eq!(matched.category.as_deref(), Some("wages"));
    }

    #[test]
    fn match_count_and_apply_are_global_and_assign_type_and_category() {
        let mut purchase = row("Card   Market", "expense");
        purchase.amount = "-100".into();
        let mut chargeback = row("Card market chargeback", "income");
        chargeback.amount = "20".into();
        let rows = vec![purchase, chargeback, row("other", "skip")];
        let rule = CategoryRule {
            pattern: " card market ".into(),
            kind: "expense".into(),
            category: Some("food".into()),
        };

        assert!(matches_pattern(&rule.pattern, &rows[0].raw_description));
        assert_eq!(count_matches(&rule.pattern, &rows), 2);
        let updated = apply_selected_rule(&rows, &rule).unwrap();
        assert!(updated[..2].iter().all(|row| row.kind == "expense"));
        assert!(updated[..2].iter().all(|row| row.category == "food"));
        assert_eq!(updated[0].amount, "-100");
        assert_eq!(updated[1].amount, "20");
        assert_eq!(updated[2].kind, "skip");
        assert_eq!(count_matches("   ", &rows), 0);
    }

    #[test]
    fn selected_rule_rejects_an_invalid_type() {
        let rule = CategoryRule {
            pattern: "market".into(),
            kind: "refund".into(),
            category: Some("food".into()),
        };
        let error = apply_selected_rule(&[row("Market", "income")], &rule).unwrap_err();
        assert!(error.contains("invalid type \"refund\""));
    }

    #[test]
    fn skip_rule_applies_to_both_transaction_types() {
        let rows = vec![
            row("Internal transfer", "expense"),
            row("Internal transfer", "income"),
        ];
        let rule = CategoryRule {
            pattern: "internal transfer".into(),
            kind: "skip".into(),
            category: None,
        };
        let updated = apply_selected_rule(&rows, &rule).unwrap();
        assert!(updated.iter().all(|row| row.kind == "skip"));
        assert_eq!(count_matches(&rule.pattern, &rows), 2);
    }

    #[test]
    fn conflict_detection_uses_normalized_patterns_and_assigned_outcomes() {
        let rules = vec![
            CategoryRule {
                pattern: " Market  ".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            },
            CategoryRule {
                pattern: "market".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            },
            CategoryRule {
                pattern: "MARKET".into(),
                kind: "income".into(),
                category: Some("refund".into()),
            },
            CategoryRule {
                pattern: "salary".into(),
                kind: "income".into(),
                category: Some("pay".into()),
            },
            CategoryRule {
                pattern: " salary ".into(),
                kind: "income".into(),
                category: Some("wages".into()),
            },
            CategoryRule {
                pattern: "transfer".into(),
                kind: "skip".into(),
                category: None,
            },
            CategoryRule {
                pattern: " transfer ".into(),
                kind: "skip".into(),
                category: Some("ignored".into()),
            },
            CategoryRule {
                pattern: "   ".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            },
        ];
        assert_eq!(conflicting_patterns(&rules), vec!["market", "salary"]);
    }

    #[test]
    fn selected_skip_rule_clears_category() {
        let rows = vec![row("Internal transfer", "expense")];
        let rule = CategoryRule {
            pattern: "internal transfer".into(),
            kind: "skip".into(),
            category: None,
        };
        let updated = apply_selected_rule(&rows, &rule).unwrap();
        assert_eq!(updated[0].kind, "skip");
        assert!(updated[0].category.is_empty());
    }
}
