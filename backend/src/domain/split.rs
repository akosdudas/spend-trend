use crate::domain::transaction::Transaction;
use rust_decimal::Decimal;
use serde::Serialize;
use std::str::FromStr;

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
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

pub fn split_row(
    row: &Transaction,
    split_amount: &str,
    split_category: &str,
) -> Result<(Transaction, Transaction), String> {
    if row.kind != "expense" && row.kind != "income" {
        return Err("Only income or expense rows can be split.".into());
    }
    let category = split_category.trim();
    if category.is_empty() {
        return Err("A category name cannot be empty.".into());
    }
    let preview = preview_split_amount(&row.amount, split_amount)?;
    let mut remainder = row.clone();
    remainder.amount = preview.remaining_amount;
    let split_off = Transaction {
        amount: preview.split_amount,
        category: category.to_string(),
        notes: String::new(),
        ..row.clone()
    };
    Ok((remainder, split_off))
}

#[cfg(test)]
mod tests {
    use super::{preview_split_amount, split_row};
    use crate::domain::transaction::Transaction;

    fn row(amount: &str) -> Transaction {
        Transaction {
            date: "2025-01-01".into(),
            amount: amount.into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: "Insurance".into(),
            category: "Bills".into(),
            notes: "original note".into(),
        }
    }

    #[test]
    fn previews_signed_rows_to_two_decimal_places_without_float_artifacts() {
        let preview = preview_split_amount("-10.00", "3.33").unwrap();
        assert_eq!(preview.split_amount, "-3.33");
        assert_eq!(preview.remaining_amount, "-6.67");
        assert_eq!(
            preview_split_amount("-10.00", "3,33").unwrap().split_amount,
            "-3.33"
        );
        assert!(preview_split_amount("-10.00", "3.3,3")
            .unwrap_err()
            .contains("positive split amount"));
        assert!(preview_split_amount("-10", "10.01").is_err());
        assert_eq!(
            preview_split_amount("12", "2.5").unwrap().remaining_amount,
            "9.50"
        );
    }

    #[test]
    fn splits_into_a_remainder_and_an_independent_row() {
        let original = row("-10.00");
        let (remainder, split_off) = split_row(&original, "3.33", " Car ").unwrap();
        assert_eq!(remainder.amount, "-6.67");
        assert_eq!(remainder.category, "Bills");
        assert_eq!(remainder.notes, "original note");
        assert_eq!(split_off.amount, "-3.33");
        assert_eq!(split_off.category, "Car");
        assert_eq!(split_off.notes, "");
        assert_eq!(split_off.date, original.date);
        assert_eq!(split_off.currency, original.currency);
        assert_eq!(split_off.kind, original.kind);
        assert_eq!(split_off.raw_description, original.raw_description);
    }

    #[test]
    fn rejects_blank_categories_and_skipped_rows() {
        assert!(split_row(&row("-10"), "2", " ").is_err());
        let mut skipped = row("-10");
        skipped.kind = "skip".into();
        assert!(split_row(&skipped, "2", "Car").is_err());
    }
}
