use crate::domain::transaction::Transaction;
use chrono::NaiveDate;
use rust_decimal::Decimal;
use std::str::FromStr;

const MAX_DATE_DISTANCE_DAYS: i64 = 3;

#[derive(Debug)]
struct Candidate {
    index: usize,
    amount: Decimal,
    currency: String,
    date: NaiveDate,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OppositePair {
    pub left: usize,
    pub right: usize,
    pub distance: i64,
}

/// Marks one-to-one, opposite-signed pairs as ordinary skip rows using only amount, currency, and
/// date. Closest dates win, with staged order breaking ties. Existing skip rows are not candidates.
pub fn mark_opposite_pairs(rows: &mut [Transaction]) -> Result<Vec<OppositePair>, String> {
    let mut candidates = Vec::new();
    for (index, row) in rows.iter().enumerate() {
        if row.kind == "skip" {
            continue;
        }
        let amount = Decimal::from_str(&row.amount)
            .map_err(|_| format!("Staged row {} has an invalid amount.", index + 1))?;
        let date = NaiveDate::parse_from_str(&row.date, "%Y-%m-%d")
            .map_err(|_| format!("Staged row {} has an invalid date.", index + 1))?;
        candidates.push(Candidate {
            index,
            amount,
            currency: row.currency.clone(),
            date,
        });
    }

    let mut possible = Vec::new();
    for left_position in 0..candidates.len() {
        for right_position in left_position + 1..candidates.len() {
            let left = &candidates[left_position];
            let right = &candidates[right_position];
            if left.currency != right.currency
                || left.amount.is_zero()
                || right.amount.is_zero()
                || left.amount.is_sign_negative() == right.amount.is_sign_negative()
                || left.amount.checked_add(right.amount) != Some(Decimal::ZERO)
            {
                continue;
            }
            let distance = (left.date - right.date).num_days().abs();
            if distance <= MAX_DATE_DISTANCE_DAYS {
                possible.push(OppositePair {
                    left: left.index,
                    right: right.index,
                    distance,
                });
            }
        }
    }

    possible.sort_by_key(|pair| (pair.distance, pair.left, pair.right));
    let mut used = vec![false; rows.len()];
    let mut pairs = Vec::new();
    for pair in possible {
        if used[pair.left] || used[pair.right] {
            continue;
        }
        used[pair.left] = true;
        used[pair.right] = true;
        for index in [pair.left, pair.right] {
            rows[index].kind = "skip".into();
            rows[index].category.clear();
        }
        pairs.push(pair);
    }
    Ok(pairs)
}

#[cfg(test)]
mod tests {
    use super::mark_opposite_pairs;
    use crate::domain::transaction::Transaction;

    fn row(date: &str, amount: &str, currency: &str, kind: &str) -> Transaction {
        Transaction {
            date: date.into(),
            amount: amount.into(),
            currency: currency.into(),
            kind: kind.into(),
            raw_description: "Row".into(),
            category: "category".into(),
            notes: String::new(),
        }
    }

    #[test]
    fn exact_opposite_amounts_on_the_same_date_are_both_skipped() {
        let mut rows = vec![
            row("2026-01-05", "-100.00", "EUR", "expense"),
            row("2026-01-05", "100.00", "EUR", "income"),
        ];
        let original_amounts = [rows[0].amount.clone(), rows[1].amount.clone()];

        let pairs = mark_opposite_pairs(&mut rows).unwrap();

        assert_eq!(pairs.len(), 1);
        assert_eq!(pairs[0].left, 0);
        assert_eq!(pairs[0].right, 1);
        assert!(rows
            .iter()
            .all(|row| row.kind == "skip" && row.category.is_empty()));
        assert_eq!(rows[0].amount, original_amounts[0]);
        assert_eq!(rows[1].amount, original_amounts[1]);
    }

    #[test]
    fn payment_and_refund_match_regardless_of_description_type_or_category() {
        let mut payment = row("2026-01-05", "-100", "EUR", "expense");
        payment.raw_description = "Card payment".into();
        payment.category = "payment".into();
        let mut refund = row("2026-01-06", "100", "EUR", "expense");
        refund.raw_description = "Refund".into();
        refund.category = "refund".into();
        let mut rows = vec![payment, refund];

        assert_eq!(mark_opposite_pairs(&mut rows).unwrap().len(), 1);
        assert!(rows.iter().all(|row| row.kind == "skip"));
    }

    #[test]
    fn three_day_window_includes_a_year_boundary() {
        let mut rows = vec![
            row("2026-12-31", "-25", "EUR", "expense"),
            row("2027-01-03", "25", "EUR", "income"),
        ];

        assert_eq!(mark_opposite_pairs(&mut rows).unwrap().len(), 1);
        assert!(rows.iter().all(|row| row.kind == "skip"));
    }

    #[test]
    fn rejects_matches_outside_the_amount_currency_date_and_sign_rules() {
        let cases = vec![
            (
                row("2026-01-01", "-10", "EUR", "expense"),
                row("2026-01-05", "10", "EUR", "income"),
            ),
            (
                row("2026-01-01", "-10", "EUR", "expense"),
                row("2026-01-01", "10", "USD", "income"),
            ),
            (
                row("2026-01-01", "-10", "EUR", "expense"),
                row("2026-01-01", "11", "EUR", "income"),
            ),
            (
                row("2026-01-01", "-10", "EUR", "expense"),
                row("2026-01-01", "-10", "EUR", "expense"),
            ),
            (
                row("2026-01-01", "0", "EUR", "income"),
                row("2026-01-01", "0", "EUR", "income"),
            ),
        ];

        for (left, right) in cases {
            let mut rows = vec![left, right];
            assert_eq!(mark_opposite_pairs(&mut rows).unwrap().len(), 0);
            assert!(rows.iter().all(|row| row.kind != "skip"));
        }
    }

    #[test]
    fn existing_skip_rows_are_not_candidates_or_changed() {
        let mut rows = vec![
            row("2026-01-01", "-10", "EUR", "skip"),
            row("2026-01-01", "10", "EUR", "income"),
        ];
        rows[0].category.clear();

        assert_eq!(mark_opposite_pairs(&mut rows).unwrap().len(), 0);
        assert_eq!(rows[0].kind, "skip");
        assert_eq!(rows[1].kind, "income");
        assert_eq!(rows[1].category, "category");
    }

    #[test]
    fn closest_date_then_staged_order_wins_and_each_row_is_used_once() {
        let mut rows = vec![
            row("2026-01-10", "-100", "EUR", "expense"),
            row("2026-01-13", "100", "EUR", "income"),
            row("2026-01-10", "100", "EUR", "income"),
            row("2026-01-11", "100", "EUR", "income"),
        ];

        assert_eq!(mark_opposite_pairs(&mut rows).unwrap().len(), 1);
        assert_eq!(rows[0].kind, "skip");
        assert_eq!(rows[1].kind, "income");
        assert_eq!(rows[2].kind, "skip");
        assert_eq!(rows[3].kind, "income");
    }

    #[test]
    fn equal_distance_ties_use_staged_order() {
        let mut rows = vec![
            row("2026-01-10", "-100", "EUR", "expense"),
            row("2026-01-11", "100", "EUR", "income"),
            row("2026-01-11", "100", "EUR", "income"),
        ];

        assert_eq!(mark_opposite_pairs(&mut rows).unwrap().len(), 1);
        assert_eq!(rows[0].kind, "skip");
        assert_eq!(rows[1].kind, "skip");
        assert_eq!(rows[2].kind, "income");
    }

    #[test]
    fn rejects_invalid_amounts_and_dates() {
        let mut invalid_amount = vec![row("2026-01-01", "bad", "EUR", "expense")];
        assert!(mark_opposite_pairs(&mut invalid_amount).is_err());

        let mut invalid_date = vec![row("bad", "-10", "EUR", "expense")];
        assert!(mark_opposite_pairs(&mut invalid_date).is_err());
    }
}
