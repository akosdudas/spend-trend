use crate::domain::staged::StagedDraft;
use std::path::{Path, PathBuf};

fn draft_path(home: &Path) -> PathBuf {
    home.join("config").join("staged.json")
}

pub fn load(home: &Path) -> Result<StagedDraft, String> {
    let path = draft_path(home);
    let loaded = super::atomic::read(&path, |bytes| {
        serde_json::from_slice::<StagedDraft>(bytes)
            .map_err(|error| format!("Invalid staged draft: {error}"))
    })?;
    match loaded {
        Some(draft) => {
            draft.validate()
                .map_err(|error| format!("{}: {error}", path.display()))?;
            Ok(draft)
        }
        None => Ok(StagedDraft::default()),
    }
}

pub fn save(home: &Path, draft: &StagedDraft) -> Result<(), String> {
    draft.validate()?;
    let mut bytes = serde_json::to_vec_pretty(draft).map_err(|error| error.to_string())?;
    bytes.push(b'\n');
    super::atomic::write(&draft_path(home), &bytes)
}

pub fn clear(home: &Path) -> Result<(), String> {
    save(home, &StagedDraft::default())
}

#[cfg(test)]
mod tests {
    use super::{clear, load, save};
    use crate::domain::{
        profile::{ImportError, SourceColumn},
        staged::{StagedDraft, StagedTransaction},
        transaction::Transaction,
    };

    fn row(description: &str) -> Transaction {
        Transaction {
            date: "2027-01-02".into(),
            amount: "-12.50".into(),
            currency: "EUR".into(),
            kind: "expense".into(),
            raw_description: description.into(),
            category: "Food".into(),
            notes: "note".into(),
        }
    }

    fn draft() -> StagedDraft {
        StagedDraft {
            rows: vec![StagedTransaction {
                transaction: row("Synthetic market"),
                source_details: Some(vec![SourceColumn {
                    name: "Reference".into(),
                    value: "synthetic-1".into(),
                }]),
                source_profile: Some("Synthetic bank".into()),
                opposite_pair: Some(row("Synthetic refund")),
            }],
            parse_errors: vec![ImportError {
                line_number: 4,
                message: "Synthetic parse error".into(),
            }],
        }
    }

    #[test]
    fn missing_draft_is_empty_and_does_not_create_a_file() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(load(temp.path()).unwrap(), StagedDraft::default());
        assert!(!temp.path().join("config/staged.json").exists());
    }

    #[test]
    fn draft_with_missing_arrays_loads_as_empty() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(temp.path().join("config")).unwrap();
        std::fs::write(temp.path().join("config/staged.json"), b"{}").unwrap();
        assert_eq!(load(temp.path()).unwrap(), StagedDraft::default());
    }

    #[test]
    fn draft_round_trip_preserves_review_metadata_and_wire_names() {
        let temp = tempfile::tempdir().unwrap();
        let expected = draft();
        save(temp.path(), &expected).unwrap();
        assert_eq!(load(temp.path()).unwrap(), expected);

        let value: serde_json::Value = serde_json::from_slice(
            &std::fs::read(temp.path().join("config/staged.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(value["rows"][0]["sourceProfile"], "Synthetic bank");
        assert_eq!(value["rows"][0]["sourceDetails"][0]["name"], "Reference");
        assert_eq!(value["rows"][0]["oppositePair"]["rawDescription"], "Synthetic refund");
        assert_eq!(value["parseErrors"][0]["lineNumber"], 4);
        assert!(value["rows"][0].get("source_profile").is_none());
        assert!(!temp.path().join("data").exists());
    }

    #[test]
    fn invalid_draft_is_rejected_without_replacing_the_existing_file() {
        let temp = tempfile::tempdir().unwrap();
        save(temp.path(), &draft()).unwrap();
        let path = temp.path().join("config/staged.json");
        let before = std::fs::read(&path).unwrap();
        let mut invalid = draft();
        invalid.rows[0].transaction.kind = "unknown".into();
        assert!(save(temp.path(), &invalid).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), before);

        std::fs::write(&path, b"{\"rows\": [}").unwrap();
        assert!(load(temp.path()).is_err());
    }

    #[test]
    fn clear_leaves_an_empty_loadable_draft() {
        let temp = tempfile::tempdir().unwrap();
        save(temp.path(), &draft()).unwrap();
        clear(temp.path()).unwrap();
        assert_eq!(load(temp.path()).unwrap(), StagedDraft::default());
    }
}
