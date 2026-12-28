use serde::Serialize;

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
