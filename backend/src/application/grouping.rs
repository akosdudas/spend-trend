use crate::{
    domain::{
        categories::YearCategories,
        groups::{self, GroupAssignment, GroupMap},
        transaction::Transaction,
    },
    storage::years::{self, SummaryRecord, YearState},
};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupView {
    pub categories: YearCategories,
    pub mapped: GroupMap,
    pub used: Vec<String>,
    pub income_used: Vec<String>,
    pub global_groups: Vec<String>,
    pub catalog_revision: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupCatalog {
    pub names: Vec<String>,
    pub revision: String,
    pub references: BTreeMap<String, Vec<i32>>,
}

pub fn expense_categories(rows: &[Transaction]) -> Vec<String> {
    rows.iter()
        .filter(|row| row.kind == "expense")
        .map(|row| row.category.trim().to_string())
        .filter(|category| !category.is_empty())
        .collect()
}

pub fn income_categories(rows: &[Transaction]) -> Vec<String> {
    rows.iter()
        .filter(|row| row.kind == "income")
        .map(|row| row.category.trim().to_string())
        .filter(|category| !category.is_empty())
        .collect()
}

fn summary_categories(rows: &[SummaryRecord], kind: &str) -> Vec<String> {
    rows.iter()
        .filter(|row| row.kind == kind)
        .map(|row| row.category.trim().to_string())
        .filter(|category| !category.is_empty())
        .collect()
}

pub fn used_categories(home: &Path, year: i32) -> Result<Vec<String>, String> {
    used_categories_of_type(home, year, "expense")
}

pub fn used_income_categories(home: &Path, year: i32) -> Result<Vec<String>, String> {
    used_categories_of_type(home, year, "income")
}

fn used_categories_of_type(home: &Path, year: i32, kind: &str) -> Result<Vec<String>, String> {
    let categories = match years::state(home, year) {
        YearState::Open => {
            let rows = years::load_transactions(home, year)?;
            if kind == "income" {
                income_categories(&rows)
            } else {
                expense_categories(&rows)
            }
        }
        YearState::Legacy => summary_categories(&years::read_summary(home, year)?, kind),
        YearState::Missing => Vec::new(),
    };
    Ok(categories
        .into_iter()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect())
}

pub fn view(home: &Path, year: i32) -> Result<GroupView, String> {
    let catalog = global_catalog(home)?;
    let categories = years::load_categories(home, year)?;
    Ok(GroupView {
        mapped: categories.expense_groups(),
        categories,
        used: used_categories(home, year)?,
        income_used: used_income_categories(home, year)?,
        global_groups: catalog.names,
        catalog_revision: catalog.revision,
    })
}

pub fn global_catalog(home: &Path) -> Result<GroupCatalog, String> {
    let (configured, revision) = crate::storage::config::load_group_catalog(home)?;
    let mut names = configured.into_iter().collect::<BTreeSet<_>>();
    let mut references: BTreeMap<String, BTreeSet<i32>> = BTreeMap::new();
    for year in years::list_years(home)? {
        for group in years::load_categories(home, year)?
            .expense
            .into_values()
            .flatten()
        {
            let group = group.trim().to_string();
            if !group.is_empty() {
                names.insert(group.clone());
                references.entry(group).or_default().insert(year);
            }
        }
    }
    Ok(GroupCatalog {
        names: names.into_iter().collect(),
        revision,
        references: references
            .into_iter()
            .map(|(group, years)| (group, years.into_iter().collect()))
            .collect(),
    })
}

pub fn save_global_catalog(
    home: &Path,
    names: &[String],
    expected_revision: &str,
) -> Result<GroupCatalog, String> {
    if names.iter().any(|name| name.trim().is_empty()) {
        return Err("A group name cannot be empty.".into());
    }
    let requested = names
        .iter()
        .map(|name| name.trim().to_string())
        .collect::<BTreeSet<_>>();
    let mut references: BTreeMap<String, Vec<i32>> = BTreeMap::new();
    for year in years::list_years(home)? {
        for group in years::load_categories(home, year)?
            .expense
            .into_values()
            .flatten()
        {
            let group = group.trim().to_string();
            if !group.is_empty() && !requested.contains(&group) {
                references.entry(group).or_default().push(year);
            }
        }
    }
    if let Some((name, referenced_years)) = references.iter().next() {
        return Err(format!(
            "Cannot remove {name}; it is referenced by year {}. Reassign its categories in each year first.",
            referenced_years.iter().map(i32::to_string).collect::<Vec<_>>().join(", ")
        ));
    }

    let (_, current_revision) = crate::storage::config::load_group_catalog(home)?;
    if current_revision != expected_revision {
        return Err("Global groups changed on disk since they were loaded. Nothing was saved; reload and try again.".into());
    }
    // Keep the intended catalog set plus every name still present in any year map. The reference
    // check above makes removal explicit, while this union preserves hand-edited/legacy maps.
    let mut preserved = requested;
    let map_names = years::list_years(home)?
        .into_iter()
        .map(|year| years::load_categories(home, year))
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .flat_map(|categories| categories.expense.into_values().flatten())
        .map(|group| group.trim().to_string())
        .filter(|group| !group.is_empty());
    preserved.extend(map_names);
    let names = preserved.into_iter().collect::<Vec<_>>();
    crate::storage::config::save_group_catalog(home, expected_revision, &names)?;
    global_catalog(home)
}

// The nearest earlier year whose map already gives this category a group.
pub fn suggestion(home: &Path, year: i32, category: &str) -> Result<Option<String>, String> {
    for other in years::list_years(home)?.into_iter().rev() {
        if other >= year {
            continue;
        }
        if let Some(group) = years::load_groups(home, other)?.get(category) {
            return Ok(Some(group.clone()));
        }
    }
    Ok(None)
}

// Fills the group of a used category that has none from the nearest earlier year that maps it.
// A category that no year maps stays without a group; the Categories tab shows it. Categories are
// kept when unused, so a year can be set up before its transactions exist. Nothing is written here.
pub fn resolve(
    home: &Path,
    year: i32,
    current: GroupMap,
    used: &[String],
) -> Result<GroupMap, String> {
    let mut map = current;
    for category in groups::missing(used, &map) {
        if let Some(group) = suggestion(home, year, &category)? {
            map.insert(category, group);
        }
    }
    Ok(map)
}

// Locking settles a year, so every used category must have a group by then.
pub fn ensure_complete(home: &Path, year: i32) -> Result<(), String> {
    let used = used_categories(home, year)?;
    let missing = groups::missing(&used, &years::load_groups(home, year)?);
    if missing.is_empty() {
        Ok(())
    } else {
        Err(format!(
            "Give {} a group in the {year} categories before locking the year.",
            missing.join(", ")
        ))
    }
}

fn reject_locked(home: &Path, year: i32) -> Result<(), String> {
    if years::is_locked(home, year) {
        return Err(format!("Year {year} is locked. Unlock it before editing."));
    }
    Ok(())
}

pub fn assign_groups(
    home: &Path,
    year: i32,
    assignments: &[GroupAssignment],
    expected_categories: &YearCategories,
    expected_catalog_revision: &str,
) -> Result<GroupView, String> {
    reject_locked(home, year)?;
    if years::state(home, year) == YearState::Legacy {
        return Err(format!(
            "Year {year} is a legacy year and its categories are read-only."
        ));
    }
    if assignments.iter().any(|assignment| assignment.year != year) {
        return Err(format!("Assignments must belong to year {year}."));
    }
    let mut categories = years::load_categories(home, year)?;
    if &categories != expected_categories {
        return Err(format!("Year {year} categories changed on disk since they were loaded. Nothing was saved; reload and try again."));
    }
    let mut map = categories.expense_groups();
    groups::assign(&mut map, assignments)?;
    let mut global_names = global_catalog(home)?.names;
    global_names.extend(map.values().cloned());
    let catalog = save_global_catalog(home, &global_names, expected_catalog_revision)?;
    categories.set_expense_groups(&map);
    years::save_categories(home, year, &categories)?;
    Ok(GroupView {
        categories,
        mapped: map,
        used: used_categories(home, year)?,
        income_used: used_income_categories(home, year)?,
        global_groups: catalog.names,
        catalog_revision: catalog.revision,
    })
}

pub fn remove_category(
    home: &Path,
    year: i32,
    kind: &str,
    category: &str,
    expected_categories: &YearCategories,
) -> Result<GroupView, String> {
    reject_locked(home, year)?;
    if years::state(home, year) == YearState::Legacy {
        return Err(format!(
            "Year {year} is a legacy year and its categories are read-only."
        ));
    }
    if kind != "expense" && kind != "income" {
        return Err("Choose Income or Expense as the category type.".into());
    }
    let category = category.trim();
    let used = if kind == "income" {
        used_income_categories(home, year)?
    } else {
        used_categories(home, year)?
    };
    if used.iter().any(|used| used == category) {
        return Err(format!(
            "{category} has transactions in {year}, so it cannot be removed. Rename it instead."
        ));
    }
    let mut categories = years::load_categories(home, year)?;
    if &categories != expected_categories {
        return Err(format!("Year {year} categories changed on disk since they were loaded. Nothing was saved; reload and try again."));
    }
    if kind == "income" {
        categories.income.remove(category);
    } else {
        categories.expense.remove(category);
    }
    years::save_categories(home, year, &categories)?;
    view(home, year)
}

pub fn add_category(
    home: &Path,
    year: i32,
    kind: &str,
    category: &str,
    expected_categories: &YearCategories,
) -> Result<GroupView, String> {
    reject_locked(home, year)?;
    if years::state(home, year) == YearState::Legacy {
        return Err(format!(
            "Year {year} is a legacy year and its categories are read-only."
        ));
    }
    if kind != "income" && kind != "expense" {
        return Err("Choose Income or Expense as the category type.".into());
    }
    let category = category.trim();
    if category.is_empty() {
        return Err("A category name cannot be empty.".into());
    }
    let mut categories = years::load_categories(home, year)?;
    if &categories != expected_categories {
        return Err(format!("Year {year} categories changed on disk since they were loaded. Nothing was saved; reload and try again."));
    }
    let added = if kind == "income" {
        categories
            .income
            .insert(category.to_string(), None)
            .is_none()
    } else {
        categories
            .expense
            .insert(category.to_string(), None)
            .is_none()
    };
    if !added {
        return Err(format!(
            "{category} is already an {kind} category in {year}."
        ));
    }
    years::save_categories(home, year, &categories)?;
    view(home, year)
}

// Copies both category pools from the nearest earlier non-empty catalog, preserving current choices
// and filling missing expense-group assignments.
pub fn copy_from_previous(
    home: &Path,
    year: i32,
    expected_categories: &YearCategories,
) -> Result<GroupView, String> {
    reject_locked(home, year)?;
    if years::state(home, year) == YearState::Legacy {
        return Err(format!(
            "Year {year} is a legacy year and its categories are read-only."
        ));
    }
    for other in years::list_years(home)?.into_iter().rev() {
        if other >= year {
            continue;
        }
        let source = years::load_categories(home, other)?;
        if source.income.is_empty() && source.expense.is_empty() {
            continue;
        }
        let mut categories = years::load_categories(home, year)?;
        if &categories != expected_categories {
            return Err(format!("Year {year} categories changed on disk since they were loaded. Nothing was saved; reload and try again."));
        }
        for (category, group) in source.expense {
            match categories.expense.entry(category) {
                std::collections::btree_map::Entry::Vacant(entry) => {
                    entry.insert(group);
                }
                std::collections::btree_map::Entry::Occupied(mut entry)
                    if entry.get().is_none() && group.is_some() =>
                {
                    entry.insert(group);
                }
                std::collections::btree_map::Entry::Occupied(_) => {}
            }
        }
        for category in source.income.keys() {
            categories.income.entry(category.clone()).or_insert(None);
        }
        years::save_categories(home, year, &categories)?;
        return view(home, year);
    }
    Err(format!(
        "No earlier year has categories to copy into {year}."
    ))
}

#[cfg(test)]
mod tests {
    use super::{
        assign_groups as assign_groups_inner, copy_from_previous, expense_categories,
        remove_category, suggestion, view, GroupView,
    };
    use crate::{
        domain::{
            groups::{GroupAssignment, GroupMap},
            transaction::Transaction,
        },
        storage::years,
    };
    use std::{fs, path::Path};

    fn row(kind: &str, category: &str) -> Transaction {
        Transaction {
            date: "2025-01-01".into(),
            amount: "-1".into(),
            currency: "EUR".into(),
            kind: kind.into(),
            raw_description: String::new(),
            category: category.into(),
            notes: String::new(),
        }
    }

    fn map(entries: &[(&str, &str)]) -> GroupMap {
        entries
            .iter()
            .map(|(category, group)| (category.to_string(), group.to_string()))
            .collect()
    }

    fn assignment(year: i32, category: &str, group: &str) -> GroupAssignment {
        GroupAssignment {
            year,
            category: category.into(),
            group: group.into(),
        }
    }

    fn assign_groups(
        home: &Path,
        year: i32,
        assignments: &[GroupAssignment],
    ) -> Result<GroupView, String> {
        let current = view(home, year)?;
        assign_groups_inner(
            home,
            year,
            assignments,
            &current.categories,
            &current.catalog_revision,
        )
    }

    #[test]
    fn only_expense_categories_are_grouped() {
        let rows = vec![
            row("expense", "food"),
            row("income", "salary"),
            row("expense", " "),
        ];
        assert_eq!(expense_categories(&rows), vec!["food"]);
    }

    #[test]
    fn view_lists_used_categories_and_the_saved_map() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[row("expense", "food"), row("expense", "rent")],
        )
        .unwrap();
        years::save_groups(temp.path(), 2025, &map(&[("food", "Food")])).unwrap();
        let found = view(temp.path(), 2025).unwrap();
        assert_eq!(found.used, vec!["food", "rent"]);
        assert_eq!(found.mapped, map(&[("food", "Food")]));
        assert_eq!(found.categories.expense_names(), vec!["food"]);
        let wire = serde_json::to_value(found).unwrap();
        assert!(wire.get("globalGroups").is_some());
        assert!(wire.get("catalogRevision").is_some());
    }

    #[test]
    fn categories_can_be_set_up_before_any_transaction_uses_them() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(temp.path(), 2025, &[row("expense", "trip")]).unwrap();
        assign_groups(temp.path(), 2025, &[assignment(2025, "trip", "Travel")]).unwrap();
        let saved = assign_groups(temp.path(), 2025, &[assignment(2025, "fuel", "Car")]).unwrap();
        assert_eq!(saved.mapped, map(&[("fuel", "Car"), ("trip", "Travel")]));
        assert_eq!(saved.used, vec!["trip"]);
        assert!(
            assign_groups(temp.path(), 2025, &[assignment(2024, "trip", "Travel")])
                .unwrap_err()
                .contains("must belong to year 2025")
        );
    }

    #[test]
    fn a_category_with_transactions_cannot_be_removed_but_an_unused_one_can() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(temp.path(), 2025, &[row("expense", "trip")]).unwrap();
        years::save_groups(
            temp.path(),
            2025,
            &map(&[("trip", "Travel"), ("fuel", "Car")]),
        )
        .unwrap();
        assert!(remove_category(
            temp.path(),
            2025,
            "expense",
            "trip",
            &years::load_categories(temp.path(), 2025).unwrap(),
        )
        .unwrap_err()
        .contains("Rename it instead"));
        let after = remove_category(
            temp.path(),
            2025,
            "expense",
            "fuel",
            &years::load_categories(temp.path(), 2025).unwrap(),
        )
        .unwrap();
        assert_eq!(after.mapped, map(&[("trip", "Travel")]));
    }

    #[test]
    fn income_categories_can_be_added_and_removed_when_unused() {
        let temp = tempfile::tempdir().unwrap();
        let current = view(temp.path(), 2025).unwrap();
        let added = super::add_category(temp.path(), 2025, "income", "Salary", &current.categories)
            .unwrap();
        assert_eq!(added.categories.income_names(), vec!["Salary"]);
        assert!(added.income_used.is_empty());

        years::save_transactions(temp.path(), 2025, &[row("income", "Salary")]).unwrap();
        let used = view(temp.path(), 2025).unwrap();
        assert_eq!(used.income_used, vec!["Salary"]);
        assert!(
            remove_category(temp.path(), 2025, "income", "Salary", &used.categories)
                .unwrap_err()
                .contains("Rename it instead")
        );

        years::save_transactions(temp.path(), 2025, &[]).unwrap();
        let unused = view(temp.path(), 2025).unwrap();
        let removed =
            remove_category(temp.path(), 2025, "income", "Salary", &unused.categories).unwrap();
        assert!(removed.categories.income.is_empty());
    }

    #[test]
    fn copying_from_the_previous_year_adds_only_missing_categories() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(
            temp.path(),
            2025,
            &map(&[("rent", "Housing"), ("fuel", "Car")]),
        )
        .unwrap();
        years::save_groups(temp.path(), 2026, &map(&[("fuel", "Transport")])).unwrap();
        let copied = copy_from_previous(
            temp.path(),
            2026,
            &years::load_categories(temp.path(), 2026).unwrap(),
        )
        .unwrap();
        assert_eq!(
            copied.mapped,
            map(&[("rent", "Housing"), ("fuel", "Transport")])
        );
        assert!(copy_from_previous(
            temp.path(),
            2020,
            &crate::domain::categories::YearCategories::default()
        )
        .unwrap_err()
        .contains("No earlier year"));
    }

    #[test]
    fn copying_previous_year_categories_copies_both_pools_and_preserves_existing_choices() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(temp.path(), 2025, &map(&[("rent", "Housing")])).unwrap();
        let mut previous = years::load_categories(temp.path(), 2025).unwrap();
        previous.expense.insert("utilities".into(), None);
        previous.income.insert("Salary".into(), None);
        years::save_categories(temp.path(), 2025, &previous).unwrap();
        let mut current = crate::domain::categories::YearCategories::default();
        current.expense.insert("rent".into(), None);
        current.income.insert("Interest".into(), None);
        years::save_categories(temp.path(), 2026, &current).unwrap();

        let copied = copy_from_previous(temp.path(), 2026, &current).unwrap();
        assert_eq!(
            copied.categories.expense.get("rent"),
            Some(&Some("Housing".into()))
        );
        assert_eq!(copied.categories.expense.get("utilities"), Some(&None));
        assert!(copied.categories.income.contains_key("Salary"));
        assert!(copied.categories.income.contains_key("Interest"));
    }

    #[test]
    fn suggestion_comes_from_the_nearest_earlier_year_that_maps_the_category() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(temp.path(), 2023, &map(&[("trip", "Holiday")])).unwrap();
        years::save_groups(temp.path(), 2024, &map(&[("trip", "Travel")])).unwrap();
        years::save_groups(temp.path(), 2026, &map(&[("trip", "Later")])).unwrap();
        assert_eq!(
            suggestion(temp.path(), 2025, "trip").unwrap(),
            Some("Travel".into())
        );
        assert_eq!(suggestion(temp.path(), 2025, "gift").unwrap(), None);
    }

    #[test]
    fn global_catalog_includes_names_from_locked_legacy_and_hand_edited_year_maps() {
        let temp = tempfile::tempdir().unwrap();
        let legacy = temp.path().join("data/2019");
        fs::create_dir_all(&legacy).unwrap();
        fs::write(
            legacy.join("summary.csv"),
            "type,category,currency,amount\nexpense,home,EUR,1\n",
        )
        .unwrap();
        years::save_groups(temp.path(), 2019, &map(&[("home", "Legacy home")])).unwrap();
        years::save_transactions(temp.path(), 2024, &[row("expense", "food")]).unwrap();
        years::save_groups(temp.path(), 2024, &map(&[("food", "Locked food")])).unwrap();
        years::lock(temp.path(), 2024).unwrap();
        years::save_groups(temp.path(), 2025, &map(&[("preconfigured", "Map-only")])).unwrap();

        let catalog_path = temp.path().join("config/groups.json");
        fs::create_dir_all(catalog_path.parent().unwrap()).unwrap();
        fs::write(
            &catalog_path,
            "[\"Unused\", \"Catalog only\", \"Unused\", \"  \"]\n",
        )
        .unwrap();
        let before_legacy = fs::read(years::categories_path(temp.path(), 2019)).unwrap();
        let before_locked = fs::read(years::categories_path(temp.path(), 2024)).unwrap();
        let before_map_only = fs::read(years::categories_path(temp.path(), 2025)).unwrap();

        let loaded = super::global_catalog(temp.path()).unwrap();
        assert_eq!(
            loaded.names,
            vec![
                "Catalog only",
                "Legacy home",
                "Locked food",
                "Map-only",
                "Unused"
            ]
        );
        assert_eq!(loaded.references["Legacy home"], vec![2019]);
        assert_eq!(loaded.references["Locked food"], vec![2024]);
        let wire = serde_json::to_value(&loaded).unwrap();
        assert!(wire.get("references").is_some());
        assert!(wire.get("revision").is_some());

        let saved = super::save_global_catalog(
            temp.path(),
            &[
                "Catalog only".into(),
                "Legacy home".into(),
                "Locked food".into(),
                "Map-only".into(),
                "Unused".into(),
                "New unused".into(),
            ],
            &loaded.revision,
        )
        .unwrap();
        assert!(saved.names.contains(&"New unused".to_string()));
        assert_eq!(
            fs::read(years::categories_path(temp.path(), 2019)).unwrap(),
            before_legacy
        );
        assert_eq!(
            fs::read(years::categories_path(temp.path(), 2024)).unwrap(),
            before_locked
        );
        assert_eq!(
            fs::read(years::categories_path(temp.path(), 2025)).unwrap(),
            before_map_only
        );
    }

    #[test]
    fn missing_catalog_is_supported_and_map_references_block_removal_until_reassigned() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(temp.path(), 2023, &map(&[("old", "Archive")])).unwrap();
        years::lock(temp.path(), 2023).unwrap();
        let loaded = super::global_catalog(temp.path()).unwrap();
        assert_eq!(loaded.names, vec!["Archive"]);
        assert_eq!(loaded.revision, "");
        assert!(
            super::save_global_catalog(temp.path(), &[], &loaded.revision)
                .unwrap_err()
                .contains("Cannot remove Archive")
        );
        assert!(!temp.path().join("config/groups.json").exists());

        let added = super::save_global_catalog(
            temp.path(),
            &["Archive".into(), "Unused".into()],
            &loaded.revision,
        )
        .unwrap();
        assert_eq!(added.names, vec!["Archive", "Unused"]);
        // Simulate the user's explicit reassignment of the only map reference.
        years::save_groups(temp.path(), 2023, &GroupMap::new()).unwrap();
        let after_reassign = super::global_catalog(temp.path()).unwrap();
        let removed =
            super::save_global_catalog(temp.path(), &["Unused".into()], &after_reassign.revision)
                .unwrap();
        assert_eq!(removed.names, vec!["Unused"]);
        assert!(removed.references.is_empty());
    }

    #[test]
    fn malformed_catalog_and_out_of_date_catalog_saves_never_overwrite_files() {
        let temp = tempfile::tempdir().unwrap();
        let catalog_path = temp.path().join("config/groups.json");
        fs::create_dir_all(catalog_path.parent().unwrap()).unwrap();
        fs::write(&catalog_path, "{ broken").unwrap();
        assert!(super::global_catalog(temp.path()).is_err());
        assert_eq!(fs::read_to_string(&catalog_path).unwrap(), "{ broken");

        fs::write(&catalog_path, "[\"Original\"]\n").unwrap();
        let loaded = super::global_catalog(temp.path()).unwrap();
        fs::write(&catalog_path, "[\"Hand edit\"]\n").unwrap();
        let error =
            super::save_global_catalog(temp.path(), &["New".into()], &loaded.revision).unwrap_err();
        assert!(error.contains("changed on disk"));
        assert_eq!(
            fs::read_to_string(&catalog_path).unwrap(),
            "[\"Hand edit\"]\n"
        );
    }

    #[test]
    fn assigning_an_unused_global_group_adds_it_to_the_catalog_and_removing_a_category_keeps_it() {
        let temp = tempfile::tempdir().unwrap();
        let added = assign_groups(
            temp.path(),
            2025,
            &[assignment(2025, "preconfigured", "Trips")],
        )
        .unwrap();
        assert_eq!(added.global_groups, vec!["Trips"]);
        let removed = remove_category(
            temp.path(),
            2025,
            "expense",
            "preconfigured",
            &years::load_categories(temp.path(), 2025).unwrap(),
        )
        .unwrap();
        assert!(removed.mapped.is_empty());
        let catalog = super::global_catalog(temp.path()).unwrap();
        assert_eq!(catalog.names, vec!["Trips"]);
        assert!(catalog.references.is_empty());
    }

    #[test]
    fn category_map_edits_refuse_to_overwrite_a_newer_hand_edit() {
        let temp = tempfile::tempdir().unwrap();
        let original = map(&[("food", "Meals")]);
        years::save_groups(temp.path(), 2025, &original).unwrap();
        let original_categories = years::load_categories(temp.path(), 2025).unwrap();
        let changed = map(&[("food", "Travel")]);
        years::save_groups(temp.path(), 2025, &changed).unwrap();

        let error = remove_category(temp.path(), 2025, "expense", "food", &original_categories)
            .unwrap_err();
        assert!(error.contains("categories changed on disk"));
        assert_eq!(years::load_groups(temp.path(), 2025).unwrap(), changed);
    }

    #[test]
    fn global_group_names_reject_blank_entries_without_writing() {
        let temp = tempfile::tempdir().unwrap();
        let catalog = super::global_catalog(temp.path()).unwrap();
        assert!(super::save_global_catalog(
            temp.path(),
            &[" ".into(), "Useful".into()],
            &catalog.revision,
        )
        .unwrap_err()
        .contains("cannot be empty"));
        assert!(!temp.path().join("config/groups.json").exists());
    }
}
