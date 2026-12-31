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

impl Transaction {
    pub(crate) fn is_exact_import_match(&self, other: &Self) -> bool {
        self.date == other.date
            && self.amount == other.amount
            && self.currency == other.currency
            && self.raw_description == other.raw_description
    }
}

#[cfg(test)]
mod tests {
    use super::Transaction;

    fn row() -> Transaction {
        Transaction {
            date: "2025-01-05".into(),
            amount: "-12.5".into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: "Market".into(),
            category: "food".into(),
            notes: "original".into(),
        }
    }

    #[test]
    fn exact_import_match_ignores_review_fields() {
        let original = row();
        let mut reviewed = original.clone();
        reviewed.kind = "income".into();
        reviewed.category = "salary".into();
        reviewed.notes = "edited".into();

        assert!(original.is_exact_import_match(&reviewed));
    }

    #[test]
    fn exact_import_match_requires_all_four_import_fields() {
        let original = row();
        let mutations: [fn(&mut Transaction); 4] = [
            |row| row.date = "2025-01-06".into(),
            |row| row.amount = "-13.5".into(),
            |row| row.currency = "USD".into(),
            |row| row.raw_description = "market".into(),
        ];

        for mutate in mutations {
            let mut changed = original.clone();
            mutate(&mut changed);
            assert!(!original.is_exact_import_match(&changed));
        }
    }
}
