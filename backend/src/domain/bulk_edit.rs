use crate::domain::{split::split_row, transaction::Transaction};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::str::FromStr;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum BulkEditOperation {
    AssignCategory {
        target_type: String,
        category: String,
    },
    ConvertCurrency {
        source_currency: String,
        target_currency: String,
        rate: String,
        direction: String,
        keep_original_in_notes: bool,
    },
    Split {
        split_amount: String,
        category: String,
    },
    Delete,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BulkConversionPreview {
    pub index: usize,
    pub amount: String,
    pub currency: String,
    pub notes: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Direction {
    Multiply,
    Divide,
}

fn normalize_rate(input: &str) -> Result<(Decimal, String), String> {
    let input = input.trim();
    if input.is_empty() || (input.contains(',') && input.contains('.')) {
        return Err(
            "Enter a positive rate using either a comma or period decimal separator.".into(),
        );
    }
    let separators = input
        .chars()
        .filter(|character| *character == ',' || *character == '.')
        .count();
    if separators > 1
        || !input
            .chars()
            .all(|character| character.is_ascii_digit() || character == ',' || character == '.')
    {
        return Err(
            "Enter a positive rate using either a comma or period decimal separator.".into(),
        );
    }
    let normalized = input.replace(',', ".");
    let rate = Decimal::from_str(&normalized).map_err(|_| {
        "Enter a positive rate using either a comma or period decimal separator.".to_string()
    })?;
    if rate <= Decimal::ZERO {
        return Err("The rate must be greater than zero.".into());
    }
    Ok((rate, rate.normalize().to_string()))
}

fn conversion_parameters(
    source_currency: &str,
    target_currency: &str,
    rate: &str,
    direction: &str,
) -> Result<(String, String, Decimal, String, Direction), String> {
    let source = source_currency.trim().to_string();
    let target = target_currency.trim().to_string();
    if source.is_empty() || target.is_empty() {
        return Err("Source and target currencies cannot be empty.".into());
    }
    if source == target {
        return Err("Source and target currencies must differ.".into());
    }
    let (rate, normalized_rate) = normalize_rate(rate)?;
    let direction = match direction {
        "multiply" => Direction::Multiply,
        "divide" => Direction::Divide,
        _ => return Err("Choose a valid conversion direction.".into()),
    };
    Ok((source, target, rate, normalized_rate, direction))
}

fn convert_row(
    row: &Transaction,
    source: &str,
    target: &str,
    rate: Decimal,
    normalized_rate: &str,
    direction: Direction,
    keep_original_in_notes: bool,
) -> Result<Transaction, String> {
    if row.kind == "skip" {
        return Err("Skipped rows cannot be converted.".into());
    }
    if row.currency.trim() != source {
        return Err(format!("The selected row is not in {source}."));
    }
    let original = Decimal::from_str(&row.amount)
        .map_err(|_| format!("Invalid transaction amount '{}'.", row.amount))?;
    let converted = match direction {
        Direction::Multiply => original.checked_mul(rate),
        Direction::Divide => original.checked_div(rate),
    }
    .ok_or_else(|| "The converted amount is outside the supported decimal range.".to_string())?
    .round_dp(2);
    let amount = if converted.is_zero() {
        "0.00".to_string()
    } else {
        format!("{converted:.2}")
    };
    let mut notes = row.notes.clone();
    if keep_original_in_notes {
        let provenance = format!("Orig: {} {} (@ {})", row.amount, source, normalized_rate);
        notes = if notes.trim().is_empty() {
            provenance
        } else {
            format!("{notes} · {provenance}")
        };
    }
    Ok(Transaction {
        amount,
        currency: target.to_string(),
        notes,
        ..row.clone()
    })
}

pub fn preview_conversion(
    rows: &[Transaction],
    source_currency: &str,
    target_currency: &str,
    rate: &str,
    direction: &str,
    keep_original_in_notes: bool,
) -> Result<Vec<BulkConversionPreview>, String> {
    let (source, target, rate, normalized_rate, direction) =
        conversion_parameters(source_currency, target_currency, rate, direction)?;
    rows.iter()
        .enumerate()
        .map(|(index, row)| {
            let converted = convert_row(
                row,
                &source,
                &target,
                rate,
                &normalized_rate,
                direction,
                keep_original_in_notes,
            )?;
            Ok(BulkConversionPreview {
                index,
                amount: converted.amount,
                currency: converted.currency,
                notes: converted.notes,
            })
        })
        .collect()
}

pub fn apply(
    rows: &[Transaction],
    indexes: &[usize],
    operation: &BulkEditOperation,
) -> Result<Vec<Transaction>, String> {
    let mut selected = vec![false; rows.len()];
    for index in indexes {
        if *index >= rows.len() {
            return Err("A selected transaction no longer exists.".into());
        }
        if std::mem::replace(&mut selected[*index], true) {
            return Err("A transaction was selected more than once.".into());
        }
    }

    match operation {
        BulkEditOperation::Delete => Ok(rows
            .iter()
            .enumerate()
            .filter_map(|(index, row)| (!selected[index]).then(|| row.clone()))
            .collect()),
        BulkEditOperation::AssignCategory {
            target_type,
            category,
        } => {
            if target_type != "expense" && target_type != "income" {
                return Err("Choose Expense or Income as the category pool.".into());
            }
            let category = category.trim();
            if category.is_empty() {
                return Err("A category name cannot be empty.".into());
            }
            let mut updated = rows.to_vec();
            for index in indexes {
                if updated[*index].kind != *target_type {
                    return Err("Selected rows must match the chosen category pool.".into());
                }
                updated[*index].category = category.to_string();
            }
            Ok(updated)
        }
        BulkEditOperation::ConvertCurrency {
            source_currency,
            target_currency,
            rate,
            direction,
            keep_original_in_notes,
        } => {
            let (source, target, rate, normalized_rate, direction) =
                conversion_parameters(source_currency, target_currency, rate, direction)?;
            let mut updated = rows.to_vec();
            for index in indexes {
                updated[*index] = convert_row(
                    &updated[*index],
                    &source,
                    &target,
                    rate,
                    &normalized_rate,
                    direction,
                    *keep_original_in_notes,
                )?;
            }
            Ok(updated)
        }
        BulkEditOperation::Split {
            split_amount,
            category,
        } => {
            if category.trim().is_empty() {
                return Err("A category name cannot be empty.".into());
            }
            let mut updated = rows.to_vec();
            let mut split_rows = Vec::with_capacity(indexes.len());
            for (index, row) in rows.iter().enumerate() {
                if !selected[index] {
                    continue;
                }
                let (remainder, split_off) = split_row(row, split_amount, category)?;
                updated[index] = remainder;
                split_rows.push(split_off);
            }
            updated.extend(split_rows);
            Ok(updated)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        apply, normalize_rate, preview_conversion, BulkConversionPreview, BulkEditOperation,
    };
    use crate::domain::transaction::Transaction;

    fn row(amount: &str, currency: &str, kind: &str, notes: &str) -> Transaction {
        Transaction {
            date: "2025-01-01".into(),
            amount: amount.into(),
            currency: currency.into(),
            kind: kind.into(),
            raw_description: "Sample".into(),
            category: "old".into(),
            notes: notes.into(),
        }
    }

    #[test]
    fn normalizes_comma_and_period_rates_and_rejects_invalid_values() {
        assert_eq!(normalize_rate(" 0,002500 ").unwrap().1, "0.0025");
        assert_eq!(normalize_rate("400.00").unwrap().1, "400");
        for invalid in [
            "", "1,2.3", "1,2,3", "1 000", "$2", "abc", "0", "0,00", "-2", "+2",
        ] {
            assert!(normalize_rate(invalid).is_err(), "accepted {invalid:?}");
        }
    }

    #[test]
    fn multiply_and_divide_directions_convert_exactly_and_preserve_sign() {
        let rows = vec![
            row("-10.00", "USD", "expense", ""),
            row("10.00", "USD", "income", ""),
            row("2.50", "USD", "expense", "refund"),
        ];
        let multiplied =
            preview_conversion(&rows, " USD ", " EUR ", "0,9", "multiply", false).unwrap();
        assert_eq!(multiplied[0].amount, "-9.00");
        assert_eq!(multiplied[1].amount, "9.00");
        assert_eq!(multiplied[2].amount, "2.25");
        let divided = preview_conversion(&rows, "USD", "EUR", "2", "divide", false).unwrap();
        assert_eq!(divided[0].amount, "-5.00");
        assert_eq!(divided[1].amount, "5.00");
        assert_eq!(divided[2].amount, "1.25");
    }

    #[test]
    fn rounds_to_two_places_and_never_formats_negative_zero() {
        let result = preview_conversion(
            &[row("-0.004", "USD", "expense", "")],
            "USD",
            "EUR",
            "1",
            "multiply",
            false,
        )
        .unwrap();
        assert_eq!(result[0].amount, "0.00");
        let rounded = preview_conversion(
            &[row("-1.239", "USD", "expense", "")],
            "USD",
            "EUR",
            "1",
            "multiply",
            false,
        )
        .unwrap();
        assert_eq!(rounded[0].amount, "-1.24");
    }

    #[test]
    fn validates_currencies_and_skipped_rows() {
        assert!(preview_conversion(&[], " ", "EUR", "1", "multiply", true).is_err());
        assert!(preview_conversion(&[], "USD", " USD ", "1", "multiply", true).is_err());
        assert!(preview_conversion(
            &[row("1", "USD", "skip", "")],
            "USD",
            "EUR",
            "1",
            "multiply",
            true
        )
        .is_err());
    }

    #[test]
    fn formats_original_provenance_for_empty_and_existing_notes() {
        let rows = vec![
            row("-10.00", "USD", "expense", " "),
            row("10.00", "USD", "income", "  Card refund  "),
        ];
        let preview =
            preview_conversion(&rows, "USD", "EUR", "0,002500", "multiply", true).unwrap();
        assert_eq!(preview[0].notes, "Orig: -10.00 USD (@ 0.0025)");
        assert_eq!(
            preview[1].notes,
            "  Card refund   · Orig: 10.00 USD (@ 0.0025)"
        );
        let without_notes =
            preview_conversion(&rows, "USD", "EUR", "1", "multiply", false).unwrap();
        assert_eq!(without_notes[0].notes, " ");
    }

    #[test]
    fn applies_selected_rows_and_validates_indexes_and_categories() {
        let rows = vec![
            row("-1", "EUR", "expense", ""),
            row("-2", "EUR", "expense", ""),
        ];
        let operation = BulkEditOperation::AssignCategory {
            target_type: "expense".into(),
            category: "  travel  ".into(),
        };
        let updated = apply(&rows, &[1], &operation).unwrap();
        assert_eq!(updated[0].category, "old");
        assert_eq!(updated[1].category, "travel");
        assert!(apply(&rows, &[2], &operation).is_err());
        assert!(apply(&rows, &[0, 0], &operation).is_err());
        let bad = BulkEditOperation::AssignCategory {
            target_type: "expense".into(),
            category: "  ".into(),
        };
        assert!(apply(&rows, &[0], &bad).is_err());
        let deleted = apply(&rows, &[0], &BulkEditOperation::Delete).unwrap();
        assert_eq!(deleted, vec![rows[1].clone()]);
    }

    #[test]
    fn splits_mixed_types_without_changing_type_and_appends_in_original_order() {
        let rows = vec![
            row("-10.00", "EUR", "expense", "first note"),
            row("20.00", "EUR", "income", "second note"),
            row("-5.00", "EUR", "expense", "untouched"),
        ];
        let operation = BulkEditOperation::Split {
            split_amount: "3,33".into(),
            category: " Car ".into(),
        };
        let updated = apply(&rows, &[1, 0], &operation).unwrap();
        assert_eq!(updated.len(), 5);
        assert_eq!(updated[0].amount, "-6.67");
        assert_eq!(updated[0].category, "old");
        assert_eq!(updated[0].notes, "first note");
        assert_eq!(updated[0].kind, "expense");
        assert_eq!(updated[1].amount, "16.67");
        assert_eq!(updated[1].notes, "second note");
        assert_eq!(updated[1].kind, "income");
        assert_eq!(updated[2], rows[2]);
        assert_eq!(updated[3].amount, "-3.33");
        assert_eq!(updated[3].category, "Car");
        assert_eq!(updated[3].notes, "");
        assert_eq!(updated[3].kind, "expense");
        assert_eq!(updated[3].raw_description, rows[0].raw_description);
        assert_eq!(updated[4].amount, "3.33");
        assert_eq!(updated[4].category, "Car");
        assert_eq!(updated[4].kind, "income");
        assert_eq!(updated[4].raw_description, rows[1].raw_description);
    }

    #[test]
    fn bulk_split_rejects_invalid_rows_without_returning_a_partial_batch() {
        let rows = vec![
            row("-10.00", "EUR", "expense", ""),
            row("-2.00", "EUR", "expense", ""),
        ];
        let operation = BulkEditOperation::Split {
            split_amount: "3.00".into(),
            category: "Car".into(),
        };
        assert!(apply(&rows, &[0, 1], &operation).is_err());
        let skipped = vec![row("-10.00", "EUR", "skip", "")];
        assert!(apply(&skipped, &[0], &operation).is_err());
        let blank_category = BulkEditOperation::Split {
            split_amount: "3.00".into(),
            category: " ".into(),
        };
        assert!(apply(&rows, &[0], &blank_category).is_err());
    }

    #[test]
    fn wire_contract_uses_camel_case_fields_and_discriminator() {
        let operation = BulkEditOperation::ConvertCurrency {
            source_currency: "USD".into(),
            target_currency: "EUR".into(),
            rate: "0.9".into(),
            direction: "multiply".into(),
            keep_original_in_notes: true,
        };
        let serialized = serde_json::to_value(operation).unwrap();
        assert_eq!(serialized["type"], "convertCurrency");
        assert_eq!(serialized["sourceCurrency"], "USD");
        assert_eq!(serialized["targetCurrency"], "EUR");
        assert_eq!(serialized["keepOriginalInNotes"], true);
        assert!(serialized.get("source_currency").is_none());

        let assignment = BulkEditOperation::AssignCategory {
            target_type: "expense".into(),
            category: "Travel".into(),
        };
        let serialized = serde_json::to_value(&assignment).unwrap();
        assert_eq!(serialized["type"], "assignCategory");
        assert_eq!(serialized["targetType"], "expense");
        assert_eq!(
            serde_json::from_value::<BulkEditOperation>(serialized).unwrap(),
            assignment
        );

        let split = BulkEditOperation::Split {
            split_amount: "3.33".into(),
            category: "Car".into(),
        };
        let serialized = serde_json::to_value(&split).unwrap();
        assert_eq!(serialized["type"], "split");
        assert!(serialized.get("targetType").is_none());
        assert_eq!(serialized["splitAmount"], "3.33");
        assert_eq!(serialized["category"], "Car");
        assert_eq!(
            serde_json::from_value::<BulkEditOperation>(serialized).unwrap(),
            split
        );

        let preview = BulkConversionPreview {
            index: 2,
            amount: "1.00".into(),
            currency: "EUR".into(),
            notes: "Orig: 1 USD (@ 1)".into(),
        };
        let serialized = serde_json::to_value(preview).unwrap();
        assert_eq!(serialized["index"], 2);
        assert_eq!(serialized["amount"], "1.00");
        assert_eq!(serialized["currency"], "EUR");
    }
}
