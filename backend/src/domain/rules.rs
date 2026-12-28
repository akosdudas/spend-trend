use super::{profile::CategoryRule, text::normalize, transaction::Transaction};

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

#[cfg(test)]
mod tests {
    use super::{apply_selected_rule, best_matching_rule, count_matches, matches_pattern};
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
    fn match_count_and_apply_share_the_same_normalizer() {
        let rows = vec![row("Card   Market", "expense"), row("other", "skip")];
        let rule = CategoryRule {
            pattern: " card market ".into(),
            kind: "income".into(),
            category: Some("refund".into()),
        };
        assert!(matches_pattern(&rule.pattern, &rows[0].raw_description));
        assert_eq!(count_matches(&rule.pattern, &rows), 1);
        assert_eq!(
            apply_selected_rule(&rows, &rule).unwrap()[0].category,
            "refund"
        );
        assert_eq!(count_matches("   ", &rows), 0);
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
