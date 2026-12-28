use crate::domain::{
    groups::{self, GroupMap},
    profile::{BankProfile, CategoryRule},
};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn config_path(home: &Path, name: &str) -> PathBuf {
    home.join("config").join(name)
}

pub fn read_json(home: &Path, name: &str, fallback: Value) -> Result<Value, String> {
    let path = config_path(home, name);
    if !path.exists() {
        return Ok(fallback);
    }
    serde_json::from_slice(&fs::read(path).map_err(|error| error.to_string())?)
        .map_err(|error| format!("Invalid {name}: {error}"))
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
    let value = read_json(home, "rules.json", json!([]))?;
    deserialize_ignoring_comment_keys(value).map_err(|error| {
        if prefix_error {
            format!("Invalid rules: {error}")
        } else {
            error
        }
    })
}

pub fn save_rules(home: &Path, rules: &[CategoryRule]) -> Result<(), String> {
    write_json(
        home,
        "rules.json",
        &serde_json::to_value(rules).map_err(|error| error.to_string())?,
    )
}

pub fn load_groups(home: &Path) -> Result<GroupMap, String> {
    let value = read_json(home, "category-groups.json", json!({}))?;
    groups::to_flat(&value)
}

pub fn save_groups(home: &Path, groups: &GroupMap) -> Result<(), String> {
    write_json(home, "category-groups.json", &groups::to_disk(groups))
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
    use super::{load_profiles, load_rules, save_profiles, write_json};
    use crate::domain::profile::BankProfile;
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
}
