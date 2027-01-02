use super::{rules::best_matching_rule, transaction::Transaction};
use chrono::{NaiveDate, NaiveDateTime};
use csv::ReaderBuilder;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, str::FromStr};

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

pub fn validate_profiles(profiles: &[BankProfile]) -> Result<(), String> {
    let mut names = HashSet::new();
    for profile in profiles {
        let name = profile.name.trim();
        if name.is_empty() {
            return Err("Profile name cannot be empty".into());
        }
        if !names.insert(name.to_lowercase()) {
            return Err(format!("Profile name {name:?} is used more than once"));
        }
        if profile.default_currency.trim().is_empty() {
            return Err(format!("Profile {name:?} needs a default currency"));
        }
        if !matches!(profile.delimiter.as_str(), "," | ";" | "\t") {
            return Err(format!(
                "Profile {name:?} delimiter must be a comma, semicolon, or tab"
            ));
        }
        if !matches!(profile.decimal_separator.as_str(), "," | ".") {
            return Err(format!(
                "Profile {name:?} decimal separator must be a comma or period"
            ));
        }
        for (field, value) in [
            ("date column", profile.date_column.as_str()),
            ("date format", profile.date_format.as_str()),
            ("amount column", profile.amount_column.as_str()),
        ] {
            if value.trim().is_empty() {
                return Err(format!("Profile {name:?} needs a {field}"));
            }
        }
        if profile
            .currency_column
            .as_deref()
            .is_some_and(|column| column.trim().is_empty())
        {
            return Err(format!("Profile {name:?} currency column cannot be empty"));
        }
        if profile
            .description_columns
            .iter()
            .any(|column| column.trim().is_empty())
        {
            return Err(format!(
                "Profile {name:?} description columns cannot be empty"
            ));
        }
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRule {
    pub pattern: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub category: Option<String>,
}

impl CategoryRule {
    pub fn validate(&self) -> Result<(), String> {
        if matches!(self.kind.as_str(), "income" | "expense" | "skip") {
            Ok(())
        } else {
            Err(format!(
                "Rule {:?} has invalid type {:?}; expected income, expense, or skip",
                self.pattern, self.kind
            ))
        }
    }
}

pub fn validate_rules(rules: &[CategoryRule]) -> Result<(), String> {
    for (index, rule) in rules.iter().enumerate() {
        rule.validate()
            .map_err(|error| format!("Rule {}: {error}", index + 1))?;
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportError {
    pub line_number: usize,
    pub message: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceColumn {
    pub name: String,
    pub value: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub rows: Vec<Transaction>,
    pub source_columns: Vec<Vec<SourceColumn>>,
    pub parsed_columns: Vec<String>,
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
    validate_rules(rules)?;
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
        source_columns: Vec::new(),
        parsed_columns: {
            let mut columns = vec![profile.date_column.clone(), profile.amount_column.clone()];
            if let Some(currency_column) = &profile.currency_column {
                columns.push(currency_column.clone());
            }
            columns.extend(profile.description_columns.iter().cloned());
            columns.sort();
            columns.dedup();
            columns
        },
        errors: Vec::new(),
    };
    for (index, item) in reader.records().enumerate() {
        let row = item.map_err(|error| error.to_string())?;
        let get = |column: usize| normalize_cell(row.get(column).unwrap_or(""));
        let source_columns = headers
            .iter()
            .enumerate()
            .map(|(column, name)| SourceColumn {
                name: name.to_string(),
                value: row.get(column).unwrap_or("").to_string(),
            })
            .collect::<Vec<_>>();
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
                Some(rule) => (
                    rule.kind.clone(),
                    if rule.kind == "skip" {
                        String::new()
                    } else {
                        rule.category.clone().unwrap_or_default()
                    },
                ),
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
            Ok(transaction) => {
                result.rows.push(transaction);
                result.source_columns.push(source_columns);
            }
            Err(message) => result.errors.push(ImportError {
                line_number: index + 2,
                message,
            }),
        }
    }
    Ok(result)
}

/// Suggest a profile only when its configured columns are present and it is the unique match.
/// No profile or path history is consulted.
pub fn suggest_profile(profiles: &[BankProfile], bytes: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(bytes)
        .trim_start_matches('\u{feff}')
        .to_string();
    let mut matched = None;

    for profile in profiles {
        let Some(delimiter) = profile.delimiter.as_bytes().first().copied() else {
            continue;
        };
        let mut reader = ReaderBuilder::new()
            .delimiter(delimiter)
            .from_reader(text.as_bytes());
        let Ok(headers) = reader.headers() else {
            continue;
        };
        let headers = headers.iter().collect::<HashSet<_>>();
        let mut columns =
            HashSet::from([profile.date_column.as_str(), profile.amount_column.as_str()]);
        if let Some(column) = profile.currency_column.as_deref() {
            columns.insert(column);
        }
        columns.extend(profile.description_columns.iter().map(String::as_str));

        if !columns.iter().all(|column| headers.contains(column)) {
            continue;
        }

        if matched.is_some() {
            return None;
        }
        matched = Some(profile.name.clone());
    }

    matched
}

#[cfg(test)]
mod tests {
    use super::{
        normalize_cell, parse_amount, parse_csv, suggest_profile, BankProfile, CategoryRule,
    };

    fn profile(name: &str, delimiter: &str, description_columns: &[&str]) -> BankProfile {
        BankProfile {
            name: name.into(),
            default_currency: "EUR".into(),
            currency_column: None,
            delimiter: delimiter.into(),
            date_column: "Date".into(),
            date_format: "%Y-%m-%d".into(),
            amount_column: "Amount".into(),
            decimal_separator: ",".into(),
            description_columns: description_columns
                .iter()
                .map(|column| (*column).into())
                .collect(),
        }
    }

    #[test]
    fn profile_suggestion_uses_a_unique_complete_header_match() {
        let profiles = vec![
            profile("Bank A", ";", &["Description"]),
            profile("Bank B", ",", &["Description"]),
        ];
        assert_eq!(
            suggest_profile(&profiles, b"Date;Amount;Description\n"),
            Some("Bank A".into())
        );
    }

    #[test]
    fn profile_suggestion_leaves_ambiguous_complete_matches_unselected() {
        let less_specific = profile("Basic", ";", &[]);
        let more_specific = profile("Detailed", ";", &["Description"]);
        assert_eq!(
            suggest_profile(
                &[less_specific.clone(), more_specific],
                b"Date;Amount;Description\n"
            ),
            None
        );
        assert_eq!(
            suggest_profile(&[less_specific.clone(), less_specific], b"Date;Amount\n"),
            None
        );
    }

    #[test]
    fn profile_suggestion_requires_all_configured_columns() {
        let profiles = vec![profile("Bank A", ";", &["Description"])];
        assert_eq!(suggest_profile(&profiles, b"Date;Amount;Memo\n"), None);
    }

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
        let input = "Date;Amount;Description;Merchant\n2025-01-03;-12,50;Card   Market;Sample Shop\n2025-01-04;bad;Other;Unknown Shop\n";
        let result = parse_csv(&profile, input.as_bytes(), &rules).unwrap();
        assert_eq!(result.rows.len(), 1);
        assert_eq!(result.rows[0].category, "food");
        assert_eq!(result.rows[0].amount, "-12.5");
        assert_eq!(result.source_columns.len(), 1);
        assert_eq!(result.source_columns[0].len(), 4);
        assert_eq!(result.source_columns[0][2].name, "Description");
        assert_eq!(result.source_columns[0][2].value, "Card   Market");
        assert_eq!(result.source_columns[0][3].name, "Merchant");
        assert_eq!(result.source_columns[0][3].value, "Sample Shop");
        assert_eq!(result.parsed_columns, vec!["Amount", "Date", "Description"]);
        let preview = serde_json::to_value(&result).unwrap();
        assert_eq!(preview["sourceColumns"][0][3]["name"], "Merchant");
        assert_eq!(preview["sourceColumns"][0][3]["value"], "Sample Shop");
        assert!(preview.get("source_columns").is_none());
        assert_eq!(preview["parsedColumns"][0], "Amount");
        assert_eq!(result.errors[0].line_number, 3);
    }

    #[test]
    fn csv_import_expense_rule_applies_to_purchase_and_chargeback() {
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
        let rules = vec![CategoryRule {
            pattern: "market".into(),
            kind: "expense".into(),
            category: Some("groceries".into()),
        }];
        let input = "Date;Amount;Description\n2025-01-03;-100;Market purchase\n2025-01-04;20;Market chargeback\n2025-01-05;5;Unmatched refund\n2025-01-06;-5;Unmatched purchase\n";
        let result = parse_csv(&profile, input.as_bytes(), &rules).unwrap();

        assert_eq!(result.rows[0].kind, "expense");
        assert_eq!(result.rows[0].category, "groceries");
        assert_eq!(result.rows[0].amount, "-100");
        assert_eq!(result.rows[1].kind, "expense");
        assert_eq!(result.rows[1].category, "groceries");
        assert_eq!(result.rows[1].amount, "20");
        assert_eq!(result.rows[2].kind, "income");
        assert_eq!(result.rows[3].kind, "expense");
    }

    #[test]
    fn csv_import_income_and_skip_rules_ignore_amount_sign() {
        let profile = profile("Sample", ";", &["Description"]);
        let rules = vec![
            CategoryRule {
                pattern: "employer".into(),
                kind: "income".into(),
                category: Some("salary".into()),
            },
            CategoryRule {
                pattern: "transfer".into(),
                kind: "skip".into(),
                category: None,
            },
        ];
        let input = "Date;Amount;Description\n2025-01-03;-25;Employer correction\n2025-01-04;100;Employer\n2025-01-05;-10;Internal transfer\n2025-01-06;10;Internal transfer\n";
        let result = parse_csv(&profile, input.as_bytes(), &rules).unwrap();

        assert_eq!(result.rows[0].kind, "income");
        assert_eq!(result.rows[0].category, "salary");
        assert_eq!(result.rows[1].kind, "income");
        assert_eq!(result.rows[2].kind, "skip");
        assert_eq!(result.rows[2].category, "");
        assert_eq!(result.rows[3].kind, "skip");
    }

    #[test]
    fn csv_import_rejects_an_invalid_rule_type() {
        let profile = profile("Sample", ";", &["Description"]);
        let rules = vec![CategoryRule {
            pattern: "market".into(),
            kind: "refund".into(),
            category: Some("groceries".into()),
        }];
        let error = parse_csv(&profile, b"Date;Amount;Description\n", &rules).unwrap_err();
        assert!(error.contains("invalid type \"refund\""));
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
