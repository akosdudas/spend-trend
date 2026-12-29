use super::{groups::GroupMap, transaction::Transaction};
use chrono::{Datelike, NaiveDate};
use rust_decimal::{prelude::ToPrimitive, Decimal};
use serde::Serialize;
use std::{collections::BTreeMap, str::FromStr};

pub type Filters = BTreeMap<String, Vec<String>>;
pub type FilterOptions = BTreeMap<String, Vec<String>>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub label: String,
    pub amount: f64,
    #[serde(rename = "type")]
    pub kind: String,
    pub currency: String,
    pub year: i32,
}

pub fn label(
    group_by: &str,
    kind: &str,
    category: &str,
    currency: &str,
    date: Option<&str>,
    groups: &GroupMap,
) -> String {
    match group_by {
        "type" => kind.to_string(),
        "currency" => currency.to_string(),
        // Every used expense category is mapped on save; an unmapped legacy category stays visible under its own name.
        "group" if kind == "expense" => groups
            .get(category)
            .cloned()
            .unwrap_or_else(|| category.to_string()),
        "group" => category.to_string(),
        "month" => date
            .and_then(|value| NaiveDate::parse_from_str(value, "%Y-%m-%d").ok())
            .map(|value| value.format("%Y-%m").to_string())
            .unwrap_or_else(|| "Annual".into()),
        "year" => date
            .and_then(|value| NaiveDate::parse_from_str(value, "%Y-%m-%d").ok())
            .map(|value| value.year().to_string())
            .unwrap_or_else(|| "Annual".into()),
        "merchant" => category.to_lowercase(),
        _ => category.to_string(),
    }
}

pub fn collect_open_year(
    group_by: &str,
    filters: &Filters,
    year: i32,
    rows: &[Transaction],
    groups: &GroupMap,
    totals: &mut BTreeMap<(String, String, String, i32), Decimal>,
) -> Result<(), String> {
    for row in rows {
        let merchant = crate::domain::text::normalize(&row.raw_description);
        let group = if row.kind == "expense" {
            label(
                "group",
                &row.kind,
                &row.category,
                &row.currency,
                Some(&row.date),
                groups,
            )
        } else {
            String::new()
        };
        if !matches_filters(
            filters,
            year,
            &row.kind,
            &row.category,
            &group,
            Some(&merchant),
            &row.currency,
        ) {
            continue;
        }
        let amount = Decimal::from_str(&row.amount).map_err(|error| error.to_string())?;
        let category = if group_by == "merchant" {
            merchant.as_str()
        } else {
            row.category.as_str()
        };
        let label = label(
            group_by,
            &row.kind,
            category,
            &row.currency,
            Some(&row.date),
            groups,
        );
        *totals
            .entry((label, row.kind.clone(), row.currency.clone(), year))
            .or_default() += if row.kind == "expense" {
            -amount
        } else {
            amount
        };
    }
    Ok(())
}

pub fn collect_summary_year(
    year: i32,
    rows: &[(String, String, String, String)],
    groups: &GroupMap,
    group_by: &str,
    filters: &Filters,
    totals: &mut BTreeMap<(String, String, String, i32), Decimal>,
) {
    for (kind, category, currency, amount) in rows {
        let group = if kind == "expense" {
            label("group", kind, category, currency, None, groups)
        } else {
            String::new()
        };
        if !matches_filters(filters, year, kind, category, &group, None, currency) {
            continue;
        }
        let amount = Decimal::from_str(amount).unwrap_or_default();
        let label = if group_by == "year" {
            year.to_string()
        } else {
            label(group_by, kind, category, currency, None, groups)
        };
        *totals
            .entry((label, kind.clone(), currency.clone(), year))
            .or_default() += amount;
    }
}

fn matches_filters(
    filters: &Filters,
    year: i32,
    kind: &str,
    category: &str,
    group: &str,
    merchant: Option<&str>,
    currency: &str,
) -> bool {
    let year = year.to_string();
    let checks = [
        ("year", Some(year.as_str())),
        ("type", Some(kind)),
        ("category", Some(category)),
        ("group", Some(group)),
        ("merchant", merchant),
        ("currency", Some(currency)),
    ];
    let matches = checks.into_iter().all(|(field, value)| {
        filters.get(field).map_or(true, |selected| {
            value.is_some_and(|value| selected.iter().any(|item| item == value))
        })
    });
    matches
}

pub fn points(totals: BTreeMap<(String, String, String, i32), Decimal>) -> Vec<Point> {
    totals
        .into_iter()
        .map(|((label, kind, currency, year), amount)| Point {
            label,
            amount: amount.to_f64().unwrap_or(0.0),
            kind,
            currency,
            year,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::Point;

    #[test]
    fn point_serializes_type_as_the_analysis_wire_field() {
        let point = Point {
            label: "Food".into(),
            amount: -3.0,
            kind: "expense".into(),
            currency: "EUR".into(),
            year: 2025,
        };
        let value = serde_json::to_value(point).unwrap();
        assert_eq!(value["type"], "expense");
        assert!(value.get("kind").is_none());
        assert_eq!(value["amount"], -3.0);
    }
}
