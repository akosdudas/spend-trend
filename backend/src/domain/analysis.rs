use super::{groups::GroupMap, transaction::Transaction};
use chrono::{Datelike, NaiveDate};
use rust_decimal::{prelude::ToPrimitive, Decimal};
use serde::Serialize;
use std::{collections::BTreeMap, str::FromStr};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub label: String,
    pub amount: f64,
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
        "group" if kind == "expense" => groups
            .get(category)
            .cloned()
            .unwrap_or_else(|| "Rest".into()),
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
    year: i32,
    rows: &[Transaction],
    groups: &GroupMap,
    totals: &mut BTreeMap<(String, String, i32), Decimal>,
) -> Result<(), String> {
    for row in rows {
        let amount = Decimal::from_str(&row.amount).map_err(|error| error.to_string())?;
        let merchant;
        let category = if group_by == "merchant" {
            merchant = crate::domain::text::normalize(&row.raw_description);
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
            .entry((label, row.currency.clone(), year))
            .or_default() += amount;
    }
    Ok(())
}

pub fn collect_summary_year(
    year: i32,
    rows: &[(String, String, String, String)],
    groups: &GroupMap,
    group_by: &str,
    totals: &mut BTreeMap<(String, String, i32), Decimal>,
) {
    for (kind, category, currency, amount) in rows {
        let amount = Decimal::from_str(amount).unwrap_or_default();
        let label = label(group_by, kind, category, currency, None, groups);
        *totals.entry((label, currency.clone(), year)).or_default() +=
            if kind == "expense" { -amount } else { amount };
    }
}

pub fn points(totals: BTreeMap<(String, String, i32), Decimal>) -> Vec<Point> {
    totals
        .into_iter()
        .map(|((label, currency, year), amount)| Point {
            label,
            amount: amount.to_f64().unwrap_or(0.0),
            currency,
            year,
        })
        .collect()
}
