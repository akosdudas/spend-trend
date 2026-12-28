use crate::{
    application::grouping,
    domain::analysis,
    storage::years::{self, YearState},
};
use rust_decimal::Decimal;
use std::{collections::BTreeMap, path::Path};

pub fn analyze(home: &Path, group_by: &str) -> Result<Vec<analysis::Point>, String> {
    let mut totals: BTreeMap<(String, String, i32), Decimal> = BTreeMap::new();
    for year in years::list_years(home)? {
        match years::state(home, year) {
            YearState::Open => {
                let rows = years::load_transactions(home, year)?;
                let year_groups =
                    grouping::effective(home, year, &grouping::transaction_categories(&rows))?;
                analysis::collect_open_year(group_by, year, &rows, &year_groups, &mut totals)?;
            }
            YearState::Legacy => {
                let records = years::read_summary(home, year)?;
                let year_groups =
                    grouping::effective(home, year, &grouping::summary_categories(&records))?;
                let rows = records
                    .into_iter()
                    .map(|row| (row.kind, row.category, row.currency, row.amount))
                    .collect::<Vec<_>>();
                analysis::collect_summary_year(year, &rows, &year_groups, group_by, &mut totals);
            }
            YearState::Missing => {}
        }
    }
    Ok(analysis::points(totals))
}

#[cfg(test)]
mod tests {
    use super::analyze;
    use crate::{domain::transaction::Transaction, storage::years};
    use std::{collections::BTreeMap, fs};

    fn row(date: &str, amount: &str, kind: &str, category: &str) -> Transaction {
        Transaction {
            date: date.into(),
            amount: amount.into(),
            currency: "EUR".into(),
            kind: kind.into(),
            raw_description: "Description".into(),
            category: category.into(),
            notes: String::new(),
        }
    }

    fn write_summary(home: &std::path::Path, year: i32, amount: &str) {
        let directory = home.join(format!("data/{year}"));
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("summary.csv"),
            format!("type,category,currency,amount\nexpense,food,EUR,{amount}\n"),
        )
        .unwrap();
    }

    fn by_year_label(home: &std::path::Path, group_by: &str) -> BTreeMap<(i32, String), f64> {
        analyze(home, group_by)
            .unwrap()
            .into_iter()
            .map(|point| ((point.year, point.label), point.amount))
            .collect()
    }

    #[test]
    fn analyze_combines_open_rows_with_legacy_years() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[
                row("2025-01-01", "-12", "expense", "food"),
                row("2025-01-02", "20", "income", "salary"),
            ],
        )
        .unwrap();
        write_summary(temp.path(), 2024, "5.00");

        let by_year = by_year_label(temp.path(), "category");
        assert_eq!(by_year[&(2024, "food".into())], -5.0);
        assert_eq!(by_year[&(2025, "food".into())], -12.0);
        assert_eq!(by_year[&(2025, "salary".into())], 20.0);
    }

    #[test]
    fn groups_come_from_each_year_with_inheritance_and_locked_years_do_not_inherit() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(
            temp.path(),
            2023,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        write_summary(temp.path(), 2024, "5.00");
        years::save_transactions(
            temp.path(),
            2025,
            &[row("2025-01-01", "-12", "expense", "food")],
        )
        .unwrap();
        years::lock(temp.path(), 2025).unwrap();

        let by_year = by_year_label(temp.path(), "group");
        assert_eq!(by_year[&(2024, "Groceries".into())], -5.0);
        assert_eq!(by_year[&(2025, "Rest".into())], -12.0);
        assert!(!years::groups_path(temp.path(), 2024).exists());
    }

    #[test]
    fn invalid_open_year_amount_fails_analysis_but_invalid_legacy_amount_is_zero() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[row("2025-01-01", "not-money", "expense", "food")],
        )
        .unwrap();
        write_summary(temp.path(), 2024, "0");
        assert!(analyze(temp.path(), "category")
            .unwrap_err()
            .contains("Invalid decimal"));

        write_summary(temp.path(), 2024, "not-money");
        years::save_transactions(temp.path(), 2025, &[]).unwrap();
        let points = analyze(temp.path(), "category").unwrap();
        assert!(points
            .iter()
            .any(|point| point.year == 2024 && point.amount == 0.0));
    }

    #[test]
    fn analysis_reads_transactions_of_open_years_that_also_have_a_summary_file() {
        let temp = tempfile::tempdir().unwrap();
        write_summary(temp.path(), 2025, "99.00");
        years::save_transactions(
            temp.path(),
            2025,
            &[row("2025-01-01", "-1", "expense", "food")],
        )
        .unwrap();
        let by_year = by_year_label(temp.path(), "category");
        assert_eq!(by_year[&(2025, "food".into())], -1.0);
        assert_eq!(by_year.len(), 1);
    }
}
