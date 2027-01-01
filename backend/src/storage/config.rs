use crate::domain::profile::{validate_rules, BankProfile, CategoryRule};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
};

fn config_path(home: &Path, name: &str) -> PathBuf {
    home.join("config").join(name)
}

pub fn read_json(home: &Path, name: &str, fallback: Value) -> Result<Value, String> {
    super::atomic::read(&config_path(home, name), |bytes| {
        serde_json::from_slice(bytes).map_err(|error| format!("Invalid {name}: {error}"))
    })
    .map(|value| value.unwrap_or(fallback))
}

pub fn write_json(home: &Path, name: &str, value: &Value) -> Result<(), String> {
    let mut bytes = serde_json::to_vec_pretty(value).map_err(|error| error.to_string())?;
    bytes.push(b'\n');
    super::atomic::write(&config_path(home, name), &bytes)
}

fn deserialize_ignoring_comment_keys<T: DeserializeOwned>(value: Value) -> Result<T, String> {
    let cleaned = value
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|mut item| {
            if let Some(object) = item.as_object_mut() {
                object.retain(|key, _| !key.starts_with('_'));
            }
            item
        })
        .collect::<Vec<_>>();
    serde_json::from_value(Value::Array(cleaned)).map_err(|error| error.to_string())
}

pub fn load_profiles(home: &Path) -> Result<Vec<BankProfile>, String> {
    let value = read_json(home, "bank-profiles.json", json!([]))?;
    deserialize_ignoring_comment_keys(value)
        .map_err(|error| format!("Invalid bank profiles: {error}"))
}

pub fn save_profiles(home: &Path, profiles: &[BankProfile]) -> Result<(), String> {
    write_json(
        home,
        "bank-profiles.json",
        &serde_json::to_value(profiles).map_err(|error| error.to_string())?,
    )
}

pub fn load_rules(home: &Path, prefix_error: bool) -> Result<Vec<CategoryRule>, String> {
    load_rules_snapshot(home, prefix_error).map(|(rules, _)| rules)
}

fn parse_rules(mut value: Value) -> Result<Vec<CategoryRule>, String> {
    let entries = value.as_array_mut().ok_or("Rules must be a JSON array")?;
    for item in entries {
        if let Some(object) = item.as_object_mut() {
            object.retain(|key, _| !key.starts_with('_'));
        }
    }
    let rules: Vec<CategoryRule> =
        serde_json::from_value(value).map_err(|error| error.to_string())?;
    validate_rules(&rules)?;
    Ok(rules)
}

// Keep the exact file bytes as a revision so edits made by hand or another app workflow cannot be
// silently replaced by a stale rule operation.
pub fn load_rules_snapshot(
    home: &Path,
    prefix_error: bool,
) -> Result<(Vec<CategoryRule>, String), String> {
    let path = config_path(home, "rules.json");
    let loaded = super::atomic::read(&path, |bytes| {
        let value: Value = serde_json::from_slice(bytes).map_err(|error| {
            if prefix_error {
                format!("Invalid rules: {error}")
            } else {
                error.to_string()
            }
        })?;
        let rules = parse_rules(value).map_err(|error| {
            if prefix_error {
                format!("Invalid rules: {error}")
            } else {
                error
            }
        })?;
        Ok((rules, bytes.to_vec()))
    })?;
    let Some((rules, raw)) = loaded else {
        return Ok((Vec::new(), String::new()));
    };
    let revision = String::from_utf8(raw)
        .map_err(|error| format!("{}: Invalid rules: {error}", path.display()))?;
    Ok((rules, revision))
}

pub fn save_rules_if_revision(
    home: &Path,
    expected_revision: &str,
    rules: &[CategoryRule],
) -> Result<String, String> {
    validate_rules(rules)?;
    let (_, current_revision) = load_rules_snapshot(home, true)?;
    if current_revision != expected_revision {
        return Err("Categorization rules changed on disk since they were loaded. Nothing was saved; restart the app to load the current rules, then try again.".into());
    }
    let mut bytes = serde_json::to_vec_pretty(rules).map_err(|error| error.to_string())?;
    bytes.push(b'\n');
    super::atomic::write(&config_path(home, "rules.json"), &bytes)?;
    String::from_utf8(bytes).map_err(|error| error.to_string())
}

// Delete by the displayed global-list index and rewrite the same named-field format as other saves.
pub fn delete_rule_if_revision(
    home: &Path,
    expected_revision: &str,
    index: usize,
) -> Result<(Vec<CategoryRule>, String), String> {
    let (mut rules, current_revision) = load_rules_snapshot(home, true)?;
    if current_revision != expected_revision {
        return Err("Categorization rules changed on disk since they were loaded. Nothing was deleted; restart the app to load the current rules, then try again.".into());
    }
    if index >= rules.len() {
        return Err(
            "The selected rule no longer exists. Restart the app to load the current rules.".into(),
        );
    }
    rules.remove(index);
    let mut bytes = serde_json::to_vec_pretty(&rules).map_err(|error| error.to_string())?;
    bytes.push(b'\n');
    super::atomic::write(&config_path(home, "rules.json"), &bytes)?;
    let revision = String::from_utf8(bytes).map_err(|error| error.to_string())?;
    Ok((rules, revision))
}

#[cfg(test)]
pub fn save_rules(home: &Path, rules: &[CategoryRule]) -> Result<(), String> {
    validate_rules(rules)?;
    write_json(
        home,
        "rules.json",
        &serde_json::to_value(rules).map_err(|error| error.to_string())?,
    )
}

// The catalog's exact contents are returned as an opaque revision so callers can refuse to
// overwrite a hand edit made after loading it. Missing files have an empty revision.
pub fn load_group_catalog(home: &Path) -> Result<(Vec<String>, String), String> {
    let path = config_path(home, "groups.json");
    let raw = super::atomic::read(&path, |bytes| {
        let _: Vec<String> = serde_json::from_slice(bytes)
            .map_err(|error| format!("{}: Invalid groups.json: {error}", path.display()))?;
        Ok(bytes.to_vec())
    })?;
    let Some(raw) = raw else {
        return Ok((Vec::new(), String::new()));
    };
    let parsed: Vec<String> = serde_json::from_slice(&raw)
        .map_err(|error| format!("{}: Invalid groups.json: {error}", path.display()))?;
    let names = parsed
        .into_iter()
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let revision = String::from_utf8(raw)
        .map_err(|error| format!("{}: groups.json is not UTF-8: {error}", path.display()))?;
    Ok((names, revision))
}

pub fn save_group_catalog(
    home: &Path,
    expected_revision: &str,
    names: &[String],
) -> Result<String, String> {
    let (_, current_revision) = load_group_catalog(home)?;
    if current_revision != expected_revision {
        return Err("Global groups changed on disk since they were loaded. Nothing was saved; reload and try again.".into());
    }
    let mut unique = BTreeSet::new();
    for name in names {
        let name = name.trim();
        if name.is_empty() {
            return Err("A group name cannot be empty.".into());
        }
        unique.insert(name.to_string());
    }
    let names = unique.into_iter().collect::<Vec<_>>();
    let mut bytes = serde_json::to_vec_pretty(&names).map_err(|error| error.to_string())?;
    bytes.push(b'\n');
    super::atomic::write(&config_path(home, "groups.json"), &bytes)?;
    String::from_utf8(bytes).map_err(|error| error.to_string())
}

pub fn load_views(home: &Path) -> Result<Value, String> {
    read_json(home, "saved-views.json", json!([]))
}

pub fn save_views(home: &Path, views: &Value) -> Result<(), String> {
    write_json(home, "saved-views.json", views)
}

pub fn load_settings(home: &Path) -> Result<Value, String> {
    read_json(home, "settings.json", json!({}))
}

pub fn save_settings(home: &Path, settings: &Value) -> Result<(), String> {
    write_json(home, "settings.json", settings)
}

#[cfg(test)]
mod tests {
    use super::{
        delete_rule_if_revision, load_profiles, load_rules, load_rules_snapshot, load_settings,
        save_profiles, save_rules_if_revision, save_settings, write_json,
    };
    use crate::domain::profile::{BankProfile, CategoryRule};
    use serde_json::json;

    #[test]
    fn underscore_keys_are_ignored_when_loading_profiles_and_rules() {
        let temp = tempfile::tempdir().unwrap();
        write_json(
            temp.path(),
            "bank-profiles.json",
            &json!([{
                "_comment": "ignored",
                "name": "Sample",
                "defaultCurrency": "EUR",
                "delimiter": ";",
                "dateColumn": "Date",
                "dateFormat": "%Y-%m-%d",
                "amountColumn": "Amount",
                "decimalSeparator": ",",
                "descriptionColumns": ["Description"]
            }]),
        )
        .unwrap();
        write_json(
            temp.path(),
            "rules.json",
            &json!([{"_note":"ignored","pattern":"market","type":"expense","category":"food"}]),
        )
        .unwrap();
        assert_eq!(load_profiles(temp.path()).unwrap()[0].name, "Sample");
        assert_eq!(
            load_rules(temp.path(), true).unwrap()[0]
                .category
                .as_deref(),
            Some("food")
        );
    }

    #[test]
    fn saved_profile_shape_keeps_existing_json_contract() {
        let temp = tempfile::tempdir().unwrap();
        let profile = BankProfile {
            name: "Sample".into(),
            default_currency: "EUR".into(),
            currency_column: None,
            delimiter: ",".into(),
            date_column: "Date".into(),
            date_format: "%Y-%m-%d".into(),
            amount_column: "Amount".into(),
            decimal_separator: ".".into(),
            description_columns: vec![],
        };
        save_profiles(temp.path(), &[profile]).unwrap();
        let value: serde_json::Value = serde_json::from_slice(
            &std::fs::read(temp.path().join("config/bank-profiles.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(value[0]["defaultCurrency"], "EUR");
        assert!(value[0].get("default_currency").is_none());
    }

    #[test]
    fn rule_save_preserves_every_rule_and_order_but_keeps_only_named_fields() {
        let temp = tempfile::tempdir().unwrap();
        write_json(
            temp.path(),
            "rules.json",
            &json!([
                {"_note":"expense", "pattern":"market", "type":"expense", "category":"food", "extra":true},
                {"pattern":"salary", "type":"income", "category":"pay"},
                {"pattern":"transfer", "type":"skip", "category":null}
            ]),
        )
        .unwrap();
        let path = temp.path().join("config/rules.json");
        let original = std::fs::read(&path).unwrap();
        let (rules, revision) = load_rules_snapshot(temp.path(), true).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), original);

        save_rules_if_revision(temp.path(), &revision, &rules).unwrap();

        let saved: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(temp.path().join("config/rules.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(
            saved,
            json!([
                {"pattern":"market", "type":"expense", "category":"food"},
                {"pattern":"salary", "type":"income", "category":"pay"},
                {"pattern":"transfer", "type":"skip", "category":null}
            ])
        );
        assert_eq!(load_rules(temp.path(), true).unwrap(), rules);
    }

    #[test]
    fn invalid_rule_type_is_rejected_when_loading() {
        let temp = tempfile::tempdir().unwrap();
        write_json(
            temp.path(),
            "rules.json",
            &json!([{"pattern":"market", "type":"refund", "category":"food"}]),
        )
        .unwrap();
        let error = load_rules(temp.path(), true).unwrap_err();
        assert!(error.contains("invalid type \"refund\""));
    }

    #[test]
    fn deletion_removes_only_the_selected_duplicate_and_rewrites_named_fields_in_order() {
        let temp = tempfile::tempdir().unwrap();
        write_json(
            temp.path(),
            "rules.json",
            &json!([
                {"_note":"first duplicate", "pattern":"market", "type":"expense", "category":"food"},
                {"_note":"selected duplicate", "pattern":"market", "type":"expense", "category":"food"},
                {"pattern":"later", "type":"income", "category":"salary"}
            ]),
        )
        .unwrap();
        let (_, revision) = load_rules_snapshot(temp.path(), true).unwrap();

        let (remaining, next_revision) =
            delete_rule_if_revision(temp.path(), &revision, 1).unwrap();
        assert_eq!(
            remaining,
            vec![
                CategoryRule {
                    pattern: "market".into(),
                    kind: "expense".into(),
                    category: Some("food".into())
                },
                CategoryRule {
                    pattern: "later".into(),
                    kind: "income".into(),
                    category: Some("salary".into())
                },
            ]
        );
        assert_ne!(next_revision, revision);
        let saved: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(temp.path().join("config/rules.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(
            saved,
            json!([
                {"pattern":"market", "type":"expense", "category":"food"},
                {"pattern":"later", "type":"income", "category":"salary"}
            ])
        );
    }

    #[test]
    fn deletion_refuses_a_stale_rules_file_without_writing() {
        let temp = tempfile::tempdir().unwrap();
        write_json(
            temp.path(),
            "rules.json",
            &json!([{"pattern":"old", "type":"expense", "category":"food"}]),
        )
        .unwrap();
        let (_, revision) = load_rules_snapshot(temp.path(), true).unwrap();
        let hand_edit =
            "[\n  {\"pattern\":\"hand edit\",\"type\":\"expense\",\"category\":\"food\"}\n]\n";
        std::fs::write(temp.path().join("config/rules.json"), hand_edit).unwrap();

        let error = delete_rule_if_revision(temp.path(), &revision, 0).unwrap_err();
        assert!(error.contains("changed on disk"));
        assert_eq!(
            std::fs::read_to_string(temp.path().join("config/rules.json")).unwrap(),
            hand_edit
        );
    }

    #[test]
    fn deletion_from_a_missing_rules_file_does_not_create_a_file() {
        let temp = tempfile::tempdir().unwrap();
        assert!(delete_rule_if_revision(temp.path(), "", 0)
            .unwrap_err()
            .contains("no longer exists"));
        assert!(!temp.path().join("config/rules.json").exists());
    }

    #[test]
    fn settings_remain_pass_through_json_with_an_optional_pair_flag() {
        let temp = tempfile::tempdir().unwrap();
        let original = json!({"futureSetting": {"enabled": true}});
        save_settings(temp.path(), &original).unwrap();
        assert_eq!(load_settings(temp.path()).unwrap(), original);

        let mut updated = original.clone();
        updated["autoSkipOppositePairs"] = json!(true);
        save_settings(temp.path(), &updated).unwrap();
        assert_eq!(load_settings(temp.path()).unwrap(), updated);
        assert_eq!(
            load_settings(temp.path()).unwrap()["futureSetting"],
            json!({"enabled": true})
        );
    }
}
