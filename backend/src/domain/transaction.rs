use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Transaction {
    pub date: String,
    pub amount: String,
    pub currency: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub raw_description: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub notes: String,
}
