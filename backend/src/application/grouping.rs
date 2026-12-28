use crate::{
    domain::{
        groups::{self, GroupMap},
        transaction::Transaction,
    },
    storage::years::{self, SummaryRecord, YearState},
};
use std::path::Path;

pub fn transaction_categories(rows: &[Transaction]) -> Vec<String> {
    rows.iter()
        .filter(|row| row.kind == "expense")
        .map(|row| row.category.clone())
        .collect()
}

pub fn summary_categories(rows: &[SummaryRecord]) -> Vec<String> {
    rows.iter()
        .filter(|row| row.kind == "expense")
        .map(|row| row.category.clone())
        .collect()
}

pub fn stored_categories(home: &Path, year: i32) -> Result<Vec<String>, String> {
    match years::state(home, year) {
        YearState::Open => Ok(transaction_categories(&years::load_transactions(
            home, year,
        )?)),
        YearState::Legacy => Ok(summary_categories(&years::read_summary(home, year)?)),
        YearState::Missing => Ok(Vec::new()),
    }
}

pub fn year_groups(home: &Path, year: i32) -> Result<GroupMap, String> {
    let used = stored_categories(home, year)?;
    effective(home, year, &used)
}

pub fn effective(home: &Path, year: i32, used: &[String]) -> Result<GroupMap, String> {
    let own = years::load_groups(home, year)?;
    if years::is_locked(home, year) {
        return Ok(own);
    }
    let added = inherited(home, year, &own, used)?;
    Ok(own.into_iter().chain(added).collect())
}

pub fn persist_inherited(home: &Path, year: i32, used: &[String]) -> Result<(), String> {
    let update = prepare_inherited(home, year, used)?;
    write_prepared(home, year, update)
}

// Reading and writing are separate so callers can fail on a bad groups file before writing anything.
pub fn prepare_inherited(
    home: &Path,
    year: i32,
    used: &[String],
) -> Result<Option<GroupMap>, String> {
    if years::is_locked(home, year) {
        return Ok(None);
    }
    let mut own = years::load_groups(home, year)?;
    let added = inherited(home, year, &own, used)?;
    if added.is_empty() {
        return Ok(None);
    }
    own.extend(added);
    Ok(Some(own))
}

pub fn write_prepared(home: &Path, year: i32, update: Option<GroupMap>) -> Result<(), String> {
    match update {
        Some(groups) => years::save_groups(home, year, &groups),
        None => Ok(()),
    }
}

fn inherited(home: &Path, year: i32, own: &GroupMap, used: &[String]) -> Result<GroupMap, String> {
    let mut sources = Vec::new();
    let all_years = years::list_years(home)?;
    for other in all_years.iter().rev().filter(|other| **other < year) {
        sources.push(years::load_groups(home, *other)?);
    }
    for other in all_years.iter().filter(|other| **other > year) {
        sources.push(years::load_groups(home, *other)?);
    }
    Ok(groups::inherited(own, used, &sources))
}

#[cfg(test)]
mod tests {
    use super::{effective, persist_inherited, year_groups};
    use crate::{
        domain::{groups::GroupMap, transaction::Transaction},
        storage::years,
    };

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

    #[test]
    fn inheritance_prefers_the_latest_earlier_year_then_the_earliest_later_year() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(
            temp.path(),
            2022,
            &map(&[("fuel", "Transport"), ("gift", "Other")]),
        )
        .unwrap();
        years::save_groups(temp.path(), 2024, &map(&[("fuel", "Car")])).unwrap();
        years::save_groups(
            temp.path(),
            2026,
            &map(&[("gift", "Presents"), ("trip", "Travel")]),
        )
        .unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[
                row("expense", "fuel"),
                row("expense", "gift"),
                row("expense", "trip"),
            ],
        )
        .unwrap();

        let groups = year_groups(temp.path(), 2025).unwrap();
        assert_eq!(groups["fuel"], "Car");
        assert_eq!(groups["gift"], "Other");
        assert_eq!(groups["trip"], "Travel");
    }

    #[test]
    fn own_entries_win_and_income_is_never_inherited() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(
            temp.path(),
            2024,
            &map(&[("food", "Food"), ("salary", "Pay")]),
        )
        .unwrap();
        years::save_groups(temp.path(), 2025, &map(&[("food", "Groceries")])).unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[row("expense", "food"), row("income", "salary")],
        )
        .unwrap();

        let groups = year_groups(temp.path(), 2025).unwrap();
        assert_eq!(groups, map(&[("food", "Groceries")]));
    }

    #[test]
    fn locked_years_ignore_inheritance() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(temp.path(), 2024, &map(&[("fuel", "Car")])).unwrap();
        years::save_transactions(temp.path(), 2025, &[row("expense", "fuel")]).unwrap();
        years::lock(temp.path(), 2025).unwrap();
        assert!(year_groups(temp.path(), 2025).unwrap().is_empty());
        assert_eq!(
            effective(temp.path(), 2025, &["fuel".into()]).unwrap(),
            map(&[])
        );
    }

    #[test]
    fn persisting_writes_only_inherited_entries_and_skips_when_nothing_is_added() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(temp.path(), 2024, &map(&[("fuel", "Car")])).unwrap();
        years::save_groups(temp.path(), 2025, &map(&[("rent", "Housing")])).unwrap();
        persist_inherited(temp.path(), 2025, &["fuel".into(), "rent".into()]).unwrap();
        assert_eq!(
            years::load_groups(temp.path(), 2025).unwrap(),
            map(&[("fuel", "Car"), ("rent", "Housing")])
        );

        years::save_groups(temp.path(), 2024, &map(&[("fuel", "Changed")])).unwrap();
        assert_eq!(
            years::load_groups(temp.path(), 2025).unwrap()["fuel"],
            "Car"
        );

        let before = std::fs::read(years::groups_path(temp.path(), 2026)).ok();
        persist_inherited(temp.path(), 2026, &[]).unwrap();
        assert_eq!(
            std::fs::read(years::groups_path(temp.path(), 2026)).ok(),
            before
        );
        assert!(!years::groups_path(temp.path(), 2026).exists());
    }
}
