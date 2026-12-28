use serde_json::{Map, Value};
use std::collections::BTreeMap;

pub type GroupMap = BTreeMap<String, String>;
pub type GroupEditor = BTreeMap<String, Vec<String>>;

pub fn to_flat(value: &Value) -> Result<GroupMap, String> {
    let object = value.as_object().ok_or("Groups must be a JSON object")?;
    let mut flat = BTreeMap::new();
    for (group, categories) in object {
        for category in categories
            .as_array()
            .ok_or("Each group must contain an array of categories")?
        {
            flat.insert(
                category
                    .as_str()
                    .ok_or("Category must be text")?
                    .to_string(),
                group.clone(),
            );
        }
    }
    Ok(flat)
}

pub fn from_flat(flat: &GroupMap) -> GroupEditor {
    let mut groups: GroupEditor = BTreeMap::new();
    for (category, group) in flat {
        groups
            .entry(group.clone())
            .or_default()
            .push(category.clone());
    }
    groups
}

pub fn to_disk(flat: &GroupMap) -> Value {
    serde_json::to_value(from_flat(flat)).unwrap_or_else(|_| Value::Object(Map::new()))
}

pub fn inherited(own: &GroupMap, used: &[String], sources: &[GroupMap]) -> GroupMap {
    used.iter()
        .filter(|category| !category.trim().is_empty() && !own.contains_key(*category))
        .filter_map(|category| {
            sources
                .iter()
                .find_map(|source| source.get(category))
                .map(|group| (category.clone(), group.clone()))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{from_flat, inherited, to_disk, to_flat, GroupMap};
    use serde_json::json;

    #[test]
    fn group_first_json_round_trips_to_category_lookup() {
        let value = json!({"Housing": ["rent", "utilities"], "Food": ["groceries"]});
        let flat = to_flat(&value).unwrap();
        assert_eq!(flat.get("rent").map(String::as_str), Some("Housing"));
        assert_eq!(to_disk(&flat), value);
    }

    #[test]
    fn flat_group_map_has_sorted_categories_for_the_editor() {
        let flat = GroupMap::from([
            ("rent".into(), "Housing".into()),
            ("utilities".into(), "Housing".into()),
        ]);
        assert_eq!(from_flat(&flat)["Housing"], vec!["rent", "utilities"]);
    }

    #[test]
    fn group_editor_rejects_non_object_and_non_text_categories() {
        assert!(to_flat(&json!(["not", "an object"])).is_err());
        assert!(to_flat(&json!({"Housing": ["rent", 3]})).is_err());
        assert!(to_flat(&json!({"Housing": "rent"})).is_err());
    }

    #[test]
    fn inheritance_takes_the_first_source_that_maps_a_used_category() {
        let own = GroupMap::from([("rent".into(), "Housing".into())]);
        let nearest = GroupMap::from([("fuel".into(), "Car".into())]);
        let farther = GroupMap::from([
            ("fuel".into(), "Transport".into()),
            ("trip".into(), "Travel".into()),
        ]);
        let used = vec![
            "rent".into(),
            "fuel".into(),
            "trip".into(),
            "unknown".into(),
            " ".into(),
        ];
        let added = inherited(&own, &used, &[nearest, farther]);
        assert_eq!(
            added,
            GroupMap::from([
                ("fuel".into(), "Car".into()),
                ("trip".into(), "Travel".into())
            ])
        );
    }
}
