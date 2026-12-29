use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};

pub type GroupMap = BTreeMap<String, String>;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GroupAssignment {
    pub year: i32,
    pub category: String,
    pub group: String,
}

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

pub fn to_disk(flat: &GroupMap) -> Value {
    let mut groups: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for (category, group) in flat {
        groups.entry(group).or_default().push(category);
    }
    serde_json::to_value(groups).unwrap_or_else(|_| Value::Object(Map::new()))
}

pub fn assign(map: &mut GroupMap, assignments: &[GroupAssignment]) -> Result<(), String> {
    for assignment in assignments {
        let category = assignment.category.trim();
        let group = assignment.group.trim();
        if category.is_empty() {
            return Err("A category name cannot be empty.".into());
        }
        if group.is_empty() {
            return Err(format!("Choose a group for {category}."));
        }
        map.insert(category.to_string(), group.to_string());
    }
    Ok(())
}

pub fn missing(used: &[String], map: &GroupMap) -> Vec<String> {
    used.iter()
        .filter(|category| !map.contains_key(*category))
        .cloned()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}

// Renaming into an existing category merges into it: the target keeps its own group.
pub fn rename_category(map: &mut GroupMap, from: &str, to: &str) {
    if let Some(group) = map.remove(from) {
        map.entry(to.to_string()).or_insert(group);
    }
}

#[cfg(test)]
mod tests {
    use super::{assign, missing, rename_category, to_disk, to_flat, GroupAssignment, GroupMap};
    use serde_json::json;

    fn map(entries: &[(&str, &str)]) -> GroupMap {
        entries
            .iter()
            .map(|(category, group)| (category.to_string(), group.to_string()))
            .collect()
    }

    fn assignment(category: &str, group: &str) -> GroupAssignment {
        GroupAssignment {
            year: 2026,
            category: category.into(),
            group: group.into(),
        }
    }

    #[test]
    fn group_first_json_round_trips_to_category_lookup() {
        let value = json!({"Housing": ["rent", "utilities"], "Food": ["groceries"]});
        let flat = to_flat(&value).unwrap();
        assert_eq!(flat.get("rent").map(String::as_str), Some("Housing"));
        assert_eq!(to_disk(&flat), value);
    }

    #[test]
    fn group_editor_rejects_non_object_and_non_text_categories() {
        assert!(to_flat(&json!(["not", "an object"])).is_err());
        assert!(to_flat(&json!({"Housing": ["rent", 3]})).is_err());
        assert!(to_flat(&json!({"Housing": "rent"})).is_err());
    }

    #[test]
    fn assignments_set_groups_and_reject_blank_names() {
        let mut current = map(&[("rent", "Living")]);
        assign(
            &mut current,
            &[
                assignment("rent", "Housing"),
                assignment("trip", " Travel "),
            ],
        )
        .unwrap();
        assert_eq!(current, map(&[("rent", "Housing"), ("trip", "Travel")]));
        assert!(assign(&mut current, &[assignment("fuel", " ")]).is_err());
        assert!(assign(&mut current, &[assignment(" ", "Car")]).is_err());
    }

    #[test]
    fn missing_lists_used_categories_without_a_group_once() {
        let current = map(&[("rent", "Housing")]);
        let used = vec!["trip".into(), "rent".into(), "trip".into()];
        assert_eq!(missing(&used, &current), vec!["trip"]);
    }

    #[test]
    fn renaming_a_category_keeps_its_group_or_merges_into_an_existing_one() {
        let mut current = map(&[("trip", "Travel"), ("holiday", "Leisure")]);
        rename_category(&mut current, "trip", "trip-xz");
        assert_eq!(
            current,
            map(&[("trip-xz", "Travel"), ("holiday", "Leisure")])
        );

        rename_category(&mut current, "trip-xz", "holiday");
        assert_eq!(current, map(&[("holiday", "Leisure")]));
    }
}
