use super::{rules::best_matching_rule, transaction::Transaction};
use chrono::{NaiveDate, NaiveDateTime};
use csv::ReaderBuilder;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::str::FromStr;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BankProfile {
    pub name: String,
    pub default_currency: String,
    #[serde(default)]
    pub currency_column: Option<String>,
    pub delimiter: String,
    pub date_column: String,
    pub date_format: String,
    pub amount_column: String,
    pub decimal_separator: String,
    #[serde(default)]
    pub description_columns: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRule {
    pub pattern: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub category: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportError {
    pub line_number: usize,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct ImportResult {
    pub rows: Vec<Transaction>,
    pub errors: Vec<ImportError>,
}

pub fn parse_amount(value: &str, separator: &str) -> Result<Decimal, String> {
    let cleaned = value
        .replace('+', "")
        .chars()
        .filter(|ch| ch.is_ascii_digit() || *ch == '-' || separator.contains(*ch))
        .collect::<String>();
    Decimal::from_str(&cleaned.replace(separator, "."))
        .map(|amount| amount.normalize())
        .map_err(|error| error.to_string())
}

pub fn normalize_cell(raw: &str) -> String {
    let mut value = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if value.starts_with('\'') && value.ends_with('\'') && value.len() >= 2 {
        value = value[1..value.len() - 1]
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
    }
    if value == "-" {
        String::new()
    } else {
        value
    }
}

pub fn parse_csv(
    profile: &BankProfile,
    bytes: &[u8],
    rules: &[CategoryRule],
) -> Result<ImportResult, String> {
    let text = String::from_utf8_lossy(bytes)
        .trim_start_matches('\u{feff}')
        .to_string();
    let delimiter = profile
        .delimiter
        .as_bytes()
        .first()
        .copied()
        .ok_or("Profile delimiter is empty")?;
    let mut reader = ReaderBuilder::new()
        .delimiter(delimiter)
        .from_reader(text.as_bytes());
    let headers = reader.headers().map_err(|error| error.to_string())?.clone();
    let locate = |name: &str| {
        headers
            .iter()
            .position(|header| header == name)
            .ok_or_else(|| format!("CSV is missing column {name:?}"))
    };
    let date_index = locate(&profile.date_column)?;
    let amount_index = locate(&profile.amount_column)?;
    let currency_index = profile.currency_column.as_deref().map(locate).transpose()?;
    let description_indices = profile
        .description_columns
        .iter()
        .map(|column| locate(column))
        .collect::<Result<Vec<_>, _>>()?;

    let mut result = ImportResult {
        rows: Vec::new(),
        errors: Vec::new(),
    };
    for (index, item) in reader.records().enumerate() {
        let row = item.map_err(|error| error.to_string())?;
        let get = |column: usize| normalize_cell(row.get(column).unwrap_or(""));
        let parsed = (|| -> Result<Transaction, String> {
            let raw_date = get(date_index);
            let date = NaiveDate::parse_from_str(&raw_date, &profile.date_format)
                .or_else(|_| {
                    NaiveDateTime::parse_from_str(&raw_date, &profile.date_format)
                        .map(|datetime| datetime.date())
                })
                .map_err(|error| error.to_string())?;
            let amount = parse_amount(&get(amount_index), &profile.decimal_separator)?;
            let currency = currency_index
                .map(&get)
                .unwrap_or_else(|| profile.default_currency.clone());
            let description = description_indices
                .iter()
                .map(|column| get(*column))
                .filter(|value| !value.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
            let default_kind = if amount.is_sign_negative() {
                "expense"
            } else {
                "income"
            };
            let (kind, category) = match best_matching_rule(rules, &description) {
                Some(rule) if rule.kind == "skip" => ("skip".to_string(), String::new()),
                Some(rule) => (rule.kind.clone(), rule.category.clone().unwrap_or_default()),
                None => (default_kind.to_string(), String::new()),
            };
            Ok(Transaction {
                date: date.to_string(),
                amount: amount.to_string(),
                currency,
                kind,
                raw_description: description,
                category,
                notes: String::new(),
            })
        })();
        match parsed {
            Ok(transaction) => result.rows.push(transaction),
            Err(message) => result.errors.push(ImportError {
                line_number: index + 2,
                message,
            }),
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::{normalize_cell, parse_amount, parse_csv, BankProfile, CategoryRule};

    #[test]
    fn amount_parser_handles_decimal_separator_and_currency_noise() {
        assert_eq!(
            parse_amount("-1.234,56 EUR", ",").unwrap().to_string(),
            "-1234.56"
        );
        assert_eq!(parse_amount("+42.10", ".").unwrap().to_string(), "42.1");
        assert!(parse_amount("not an amount", ".").is_err());
    }

    #[test]
    fn profile_cell_normalization_matches_import_contract() {
        assert_eq!(normalize_cell("  '  Card   purchase '  "), "Card purchase");
        assert_eq!(normalize_cell("-"), "");
    }

    #[test]
    fn csv_import_uses_longest_rule_and_reports_invalid_rows() {
        let profile = BankProfile {
            name: "Sample".into(),
            default_currency: "EUR".into(),
            currency_column: None,
            delimiter: ";".into(),
            date_column: "Date".into(),
            date_format: "%Y-%m-%d".into(),
            amount_column: "Amount".into(),
            decimal_separator: ",".into(),
            description_columns: vec!["Description".into()],
        };
        let rules = vec![
            CategoryRule {
                pattern: "market".into(),
                kind: "expense".into(),
                category: Some("general".into()),
            },
            CategoryRule {
                pattern: "card market".into(),
                kind: "expense".into(),
                category: Some("food".into()),
            },
        ];
        let input =
            "Date;Amount;Description\n2025-01-03;-12,50;Card   Market\n2025-01-04;bad;Other\n";
        let result = parse_csv(&profile, input.as_bytes(), &rules).unwrap();
        assert_eq!(result.rows.len(), 1);
        assert_eq!(result.rows[0].category, "food");
        assert_eq!(result.rows[0].amount, "-12.5");
        assert_eq!(result.errors[0].line_number, 3);
    }

    #[test]
    fn wire_names_match_typescript_contract() {
        let transaction = crate::domain::transaction::Transaction {
            date: "2025-01-01".into(),
            amount: "1.00".into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: "Market".into(),
            category: "food".into(),
            notes: String::new(),
        };
        let json = serde_json::to_value(transaction).unwrap();
        assert_eq!(json["type"], "expense");
        assert_eq!(json["rawDescription"], "Market");
        assert!(json.get("raw_description").is_none());

        let rule = CategoryRule {
            pattern: "market".into(),
            kind: "skip".into(),
            category: None,
        };
        let json = serde_json::to_value(rule).unwrap();
        assert_eq!(json["type"], "skip");
    }
}
