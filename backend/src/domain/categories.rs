use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Per-year category catalog. Income values are always null; expense values are their group,
/// or null until a group is assigned.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YearCategories {
    #[serde(default)]
    pub income: BTreeMap<String, Option<String>>,
    #[serde(default)]
    pub expense: BTreeMap<String, Option<String>>,
}

impl YearCategories {
    #[cfg(test)]
    pub fn income_names(&self) -> Vec<String> {
        self.income.keys().cloned().collect()
    }

    #[cfg(test)]
    pub fn expense_names(&self) -> Vec<String> {
        self.expense.keys().cloned().collect()
    }

    pub fn expense_groups(&self) -> BTreeMap<String, String> {
        self.expense
            .iter()
            .filter_map(|(category, group)| group.clone().map(|group| (category.clone(), group)))
            .collect()
    }

    pub fn set_expense_groups(&mut self, groups: &BTreeMap<String, String>) {
        for (category, group) in groups {
            self.expense.insert(category.clone(), Some(group.clone()));
        }
        for (category, group) in &mut self.expense {
            if !groups.contains_key(category) {
                *group = None;
            }
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self
            .income
            .keys()
            .chain(self.expense.keys())
            .any(|name| name.trim().is_empty())
        {
            return Err("Category names cannot be empty.".into());
        }
        if self.income.values().any(Option::is_some) {
            return Err("Income categories cannot have group assignments.".into());
        }
        if self
            .expense
            .values()
            .flatten()
            .any(|group| group.trim().is_empty())
        {
            return Err("Expense group assignments cannot be empty.".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::YearCategories;
    use serde_json::json;

    #[test]
    fn category_maps_round_trip_with_unassigned_expenses_and_income() {
        let value = json!({
            "income": {"Salary": null},
            "expense": {"Food": "Living", "Rent": null}
        });
        let categories: YearCategories = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(
            categories.expense_groups().get("Food").map(String::as_str),
            Some("Living")
        );
        assert_eq!(categories.expense_names(), vec!["Food", "Rent"]);
        assert_eq!(categories.income_names(), vec!["Salary"]);
        assert_eq!(serde_json::to_value(categories).unwrap(), value);
    }
}
