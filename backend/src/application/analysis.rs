use crate::{
    domain::{analysis, groups},
    storage::{config, years},
};
use rust_decimal::Decimal;
use std::{collections::BTreeMap, path::Path};

pub fn analyze(home: &Path, group_by: &str) -> Result<Vec<analysis::Point>, String> {
    let mut totals: BTreeMap<(String, String, i32), Decimal> = BTreeMap::new();
    for year in years::list_years(home)? {
        let year_state = years::state(home, year);
        let year_groups = if year_state == years::YearState::Summarized {
            match years::load_group_snapshot(home, year)? {
                Some(snapshot) => groups::to_flat(&snapshot)?,
                None => config::load_groups(home)?,
            }
        } else {
            config::load_groups(home)?
        };
        match year_state {
            years::YearState::Open => {
                let rows = years::load_transactions(home, year)?;
                analysis::collect_open_year(group_by, year, &rows, &year_groups, &mut totals)?;
            }
            years::YearState::Summarized => {
                let rows = years::read_summary(home, year)?
                    .into_iter()
                    .map(|row| (row.kind, row.category, row.currency, row.amount))
                    .collect::<Vec<_>>();
                analysis::collect_summary_year(year, &rows, &year_groups, group_by, &mut totals);
            }
            years::YearState::Missing => {}
        }
    }
    Ok(analysis::points(totals))
}

#[cfg(test)]
mod tests {
    use super::analyze;
    use crate::{
        domain::transaction::Transaction,
        storage::{config, years},
    };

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

    #[test]
    fn analyze_combines_open_rows_with_summarized_years() {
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
        years::write_summary(
            temp.path(),
            2024,
            &[(
                "expense".into(),
                "food".into(),
                "EUR".into(),
                rust_decimal::Decimal::new(500, 2),
            )],
        )
        .unwrap();
        config::save_groups(temp.path(), &Default::default()).unwrap();

        let points = analyze(temp.path(), "category").unwrap();
        let by_year: std::collections::BTreeMap<_, _> = points
            .into_iter()
            .map(|point| ((point.year, point.label), point.amount))
            .collect();
        assert_eq!(by_year[&(2024, "food".into())], -5.0);
        assert_eq!(by_year[&(2025, "food".into())], -12.0);
        assert_eq!(by_year[&(2025, "salary".into())], 20.0);
    }

    #[test]
    fn invalid_open_year_amount_fails_analysis_but_invalid_summary_amount_is_zero() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[row("2025-01-01", "not-money", "expense", "food")],
        )
        .unwrap();
        years::write_summary(
            temp.path(),
            2024,
            &[(
                "expense".into(),
                "food".into(),
                "EUR".into(),
                rust_decimal::Decimal::ZERO,
            )],
        )
        .unwrap();
        config::save_groups(temp.path(), &Default::default()).unwrap();
        assert!(analyze(temp.path(), "category")
            .unwrap_err()
            .contains("Invalid decimal"));

        years::remove_summary(temp.path(), 2024).unwrap();
        std::fs::write(
            years::summary_path(temp.path(), 2024),
            "type,category,currency,amount\nexpense,food,EUR,not-money\n",
        )
        .unwrap();
        years::save_transactions(temp.path(), 2025, &[]).unwrap();
        let points = analyze(temp.path(), "category").unwrap();
        assert!(points
            .iter()
            .any(|point| point.year == 2024 && point.amount == 0.0));
    }
}
