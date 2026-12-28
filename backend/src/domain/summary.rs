use super::transaction::Transaction;
use rust_decimal::Decimal;
use serde::Serialize;
use std::collections::BTreeMap;
use std::str::FromStr;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoricalSummary {
    pub year: i32,
    #[serde(rename = "type")]
    pub kind: String,
    pub category: String,
    pub currency: String,
    pub amount: String,
}

pub fn summarize(rows: &[Transaction]) -> Result<Vec<(String, String, String, Decimal)>, String> {
    let mut sums: BTreeMap<(String, String, String), Decimal> = BTreeMap::new();
    for row in rows {
        let amount = Decimal::from_str(&row.amount)
            .map_err(|error| error.to_string())?
            .abs();
        *sums
            .entry((row.kind.clone(), row.category.clone(), row.currency.clone()))
            .or_default() += amount;
    }
    Ok(sums
        .into_iter()
        .map(|((kind, category, currency), amount)| (kind, category, currency, amount))
        .collect())
}
