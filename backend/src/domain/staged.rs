use crate::domain::{
    profile::{ImportError, SourceColumn},
    transaction::Transaction,
};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StagedTransaction {
    #[serde(flatten)]
    pub transaction: Transaction,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_details: Option<Vec<SourceColumn>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_profile: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opposite_pair: Option<Transaction>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StagedDraft {
    #[serde(default)]
    pub rows: Vec<StagedTransaction>,
    #[serde(default)]
    pub parse_errors: Vec<ImportError>,
}

impl StagedDraft {
    pub fn validate(&self) -> Result<(), String> {
        for (index, row) in self.rows.iter().enumerate() {
            if !matches!(row.transaction.kind.as_str(), "income" | "expense" | "skip") {
                return Err(format!(
                    "Staged row {} has invalid type {:?}; expected income, expense, or skip",
                    index + 1,
                    row.transaction.kind
                ));
            }
        }
        Ok(())
    }
}
