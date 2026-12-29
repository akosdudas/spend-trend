use crate::{
    application::grouping,
    domain::analysis,
    storage::years::{self, YearState},
};
use rust_decimal::Decimal;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

pub fn analyze(
    home: &Path,
    group_by: &str,
    filters: &analysis::Filters,
) -> Result<Vec<analysis::Point>, String> {
    let mut totals: BTreeMap<(String, String, String, i32), Decimal> = BTreeMap::new();
    for year in years::list_years(home)? {
        match years::state(home, year) {
            YearState::Open => {
                let rows = years::load_transactions(home, year)?;
                let year_groups = grouping::view(home, year)?.mapped;
                analysis::collect_open_year(
                    group_by,
                    filters,
                    year,
                    &rows,
                    &year_groups,
                    &mut totals,
                )?;
            }
            YearState::Legacy => {
                let records = years::read_summary(home, year)?;
                let year_groups = grouping::view(home, year)?.mapped;
                let rows = records
                    .into_iter()
                    .map(|row| (row.kind, row.category, row.currency, row.amount))
                    .collect::<Vec<_>>();
                analysis::collect_summary_year(
                    year,
                    &rows,
                    &year_groups,
                    group_by,
                    filters,
                    &mut totals,
                );
            }
            YearState::Missing => {}
        }
    }
    Ok(analysis::points(totals))
}

pub fn filter_options(home: &Path) -> Result<analysis::FilterOptions, String> {
    let mut options: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for year in years::list_years(home)? {
        let year_groups = grouping::view(home, year)?.mapped;
        let year_value = year.to_string();
        match years::state(home, year) {
            YearState::Open => {
                for row in years::load_transactions(home, year)? {
                    let merchant = crate::domain::text::normalize(&row.raw_description);
                    add_option(&mut options, "year", &year_value);
                    add_option(&mut options, "type", &row.kind);
                    add_option(&mut options, "category", &row.category);
                    if row.kind == "expense" {
                        add_option(
                            &mut options,
                            "group",
                            &analysis::label(
                                "group",
                                &row.kind,
                                &row.category,
                                &row.currency,
                                Some(&row.date),
                                &year_groups,
                            ),
                        );
                    }
                    add_option(&mut options, "merchant", &merchant);
                    add_option(&mut options, "currency", &row.currency);
                }
            }
            YearState::Legacy => {
                for row in years::read_summary(home, year)? {
                    add_option(&mut options, "year", &year_value);
                    add_option(&mut options, "type", &row.kind);
                    add_option(&mut options, "category", &row.category);
                    if row.kind == "expense" {
                        add_option(
                            &mut options,
                            "group",
                            &analysis::label(
                                "group",
                                &row.kind,
                                &row.category,
                                &row.currency,
                                None,
                                &year_groups,
                            ),
                        );
                    }
                    add_option(&mut options, "currency", &row.currency);
                }
            }
            YearState::Missing => {}
        }
    }
    Ok(options
        .into_iter()
        .map(|(field, values)| (field, values.into_iter().collect()))
        .collect())
}

fn add_option(options: &mut BTreeMap<String, BTreeSet<String>>, field: &str, value: &str) {
    if !value.is_empty() {
        options
            .entry(field.into())
            .or_default()
            .insert(value.into());
    }
}

#[cfg(test)]
mod tests {
    use super::{analyze, filter_options};
    use crate::{
        domain::{analysis, transaction::Transaction},
        storage::years,
    };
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
        analyze(home, group_by, &analysis::Filters::new())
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
        assert_eq!(by_year[&(2024, "food".into())], 5.0);
        assert_eq!(by_year[&(2025, "food".into())], 12.0);
        assert_eq!(by_year[&(2025, "salary".into())], 20.0);
    }

    #[test]
    fn year_grouping_labels_legacy_years_and_keeps_open_years_distinct() {
        let temp = tempfile::tempdir().unwrap();
        write_summary(temp.path(), 2022, "5.00");
        write_summary(temp.path(), 2023, "7.00");
        years::save_transactions(
            temp.path(),
            2024,
            &[row("2024-01-01", "-11", "expense", "food")],
        )
        .unwrap();

        let points = analyze(temp.path(), "year", &analysis::Filters::new()).unwrap();
        assert_eq!(points.len(), 3);
        let values = points
            .into_iter()
            .map(|point| (point.label, (point.year, point.amount)))
            .collect::<BTreeMap<_, _>>();
        assert_eq!(values["2022"], (2022, 5.0));
        assert_eq!(values["2023"], (2023, 7.0));
        assert_eq!(values["2024"], (2024, 11.0));
        assert!(!values.contains_key("Annual"));
    }

    #[test]
    fn groups_come_only_from_each_years_own_map() {
        let temp = tempfile::tempdir().unwrap();
        years::save_groups(
            temp.path(),
            2023,
            &[("food".to_string(), "Other".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[row("2025-01-01", "-12", "expense", "food")],
        )
        .unwrap();
        years::save_groups(
            temp.path(),
            2025,
            &[("food".to_string(), "Groceries".to_string())]
                .into_iter()
                .collect(),
        )
        .unwrap();

        let by_year = by_year_label(temp.path(), "group");
        assert_eq!(by_year[&(2025, "Groceries".into())], 12.0);
        assert!(!by_year.contains_key(&(2025, "Other".into())));
    }

    #[test]
    fn year_local_categories_mapped_to_one_global_group_share_the_cross_year_series() {
        let temp = tempfile::tempdir().unwrap();
        write_summary(temp.path(), 2024, "5.00");
        // The summary fixture's category is `food`; the open year uses a different local name.
        years::save_groups(
            temp.path(),
            2024,
            &[("food".to_string(), "Living".to_string())].into(),
        )
        .unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[row("2025-01-01", "-12", "expense", "groceries")],
        )
        .unwrap();
        years::save_groups(
            temp.path(),
            2025,
            &[("groceries".to_string(), "Living".to_string())].into(),
        )
        .unwrap();

        let groups = analyze(temp.path(), "group", &analysis::Filters::new()).unwrap();
        let amounts = groups
            .into_iter()
            .map(|point| ((point.year, point.label), point.amount))
            .collect::<BTreeMap<_, _>>();
        assert_eq!(amounts[&(2024, "Living".into())], 5.0);
        assert_eq!(amounts[&(2025, "Living".into())], 12.0);
        assert_eq!(amounts.len(), 2);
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
        assert!(analyze(temp.path(), "category", &analysis::Filters::new())
            .unwrap_err()
            .contains("Invalid decimal"));

        write_summary(temp.path(), 2024, "not-money");
        years::save_transactions(temp.path(), 2025, &[]).unwrap();
        let points = analyze(temp.path(), "category", &analysis::Filters::new()).unwrap();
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
        assert_eq!(by_year[&(2025, "food".into())], 1.0);
        assert_eq!(by_year.len(), 1);
    }

    #[test]
    fn type_filter_selects_one_or_multiple_types_across_open_and_legacy_years() {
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
        let directory = temp.path().join("data/2024");
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("summary.csv"),
            "type,category,currency,amount\nexpense,food,EUR,5.00\nincome,salary,EUR,8.00\n",
        )
        .unwrap();

        let expenses = analyze(
            temp.path(),
            "type",
            &[("type".into(), vec!["expense".into()])].into(),
        )
        .unwrap();
        assert_eq!(expenses.iter().map(|point| point.amount).sum::<f64>(), 17.0);
        assert!(expenses.iter().all(|point| point.label == "expense"));

        let income = analyze(
            temp.path(),
            "type",
            &[("type".into(), vec!["income".into()])].into(),
        )
        .unwrap();
        assert_eq!(income.iter().map(|point| point.amount).sum::<f64>(), 28.0);
        assert!(income.iter().all(|point| point.label == "income"));

        let both = analyze(temp.path(), "category", &analysis::Filters::new()).unwrap();
        assert_eq!(both.len(), 4);
    }

    #[test]
    fn filters_combine_with_and_and_options_include_available_values() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[
                row("2025-01-01", "-12", "expense", "food"),
                row("2025-01-02", "-4", "expense", "rent"),
                row("2025-01-03", "20", "income", "salary"),
            ],
        )
        .unwrap();
        years::save_groups(
            temp.path(),
            2025,
            &[
                ("food".into(), "Groceries".into()),
                ("rent".into(), "Home".into()),
            ]
            .into(),
        )
        .unwrap();
        let filters = [
            ("year".into(), vec!["2025".into()]),
            ("type".into(), vec!["expense".into()]),
            ("group".into(), vec!["Groceries".into()]),
            ("currency".into(), vec!["EUR".into()]),
        ]
        .into();
        let points = analyze(temp.path(), "category", &filters).unwrap();
        assert_eq!(points.len(), 1);
        assert_eq!(points[0].label, "food");
        assert_eq!(points[0].amount, 12.0);

        let options = filter_options(temp.path()).unwrap();
        assert_eq!(options["category"], vec!["food", "rent", "salary"]);
        assert_eq!(options["group"], vec!["Groceries", "Home"]);
        assert!(options["merchant"].contains(&"description".to_string()));
    }

    #[test]
    fn refunds_and_income_reversals_keep_analytical_signs_and_types_separate() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[
                row("2025-01-01", "-100", "expense", "shared"),
                row("2025-01-02", "20", "expense", "shared"),
                row("2025-01-03", "30", "income", "shared"),
                row("2025-01-04", "-5", "income", "shared"),
            ],
        )
        .unwrap();

        let points = analyze(temp.path(), "category", &analysis::Filters::new()).unwrap();
        assert_eq!(points.len(), 2);
        let expense = points.iter().find(|point| point.kind == "expense").unwrap();
        let income = points.iter().find(|point| point.kind == "income").unwrap();
        assert_eq!(expense.label, "shared");
        assert_eq!(expense.amount, 80.0);
        assert_eq!(income.label, "shared");
        assert_eq!(income.amount, 25.0);
        let expenses_only = analyze(
            temp.path(),
            "category",
            &[("type".into(), vec!["expense".into()])].into(),
        )
        .unwrap();
        assert_eq!(expenses_only.len(), 1);
        assert_eq!(expenses_only[0].amount, 80.0);
        assert_eq!(expenses_only[0].kind, "expense");
    }

    #[test]
    fn same_group_label_keeps_expense_and_income_as_separate_values() {
        let temp = tempfile::tempdir().unwrap();
        years::save_transactions(
            temp.path(),
            2025,
            &[
                row("2025-01-01", "-10", "expense", "food"),
                row("2025-01-02", "10", "income", "Living"),
            ],
        )
        .unwrap();
        years::save_groups(
            temp.path(),
            2025,
            &[("food".to_string(), "Living".to_string())].into(),
        )
        .unwrap();

        let points = analyze(temp.path(), "group", &analysis::Filters::new()).unwrap();
        assert_eq!(points.len(), 2);
        assert!(points
            .iter()
            .any(|point| point.kind == "expense" && point.amount == 10.0));
        assert!(points
            .iter()
            .any(|point| point.kind == "income" && point.amount == 10.0));
    }

    #[test]
    fn identical_labels_remain_separate_by_currency_and_year() {
        let temp = tempfile::tempdir().unwrap();
        let mut usd = row("2025-01-01", "-2", "expense", "food");
        usd.currency = "USD".into();
        years::save_transactions(
            temp.path(),
            2025,
            &[row("2025-01-01", "-1", "expense", "food"), usd],
        )
        .unwrap();
        years::save_transactions(
            temp.path(),
            2024,
            &[row("2024-01-01", "-3", "expense", "food")],
        )
        .unwrap();

        let points = analyze(temp.path(), "category", &analysis::Filters::new()).unwrap();
        assert_eq!(points.len(), 3);
        assert!(points
            .iter()
            .any(|point| point.year == 2024 && point.currency == "EUR" && point.amount == 3.0));
        assert!(points
            .iter()
            .any(|point| point.year == 2025 && point.currency == "EUR" && point.amount == 1.0));
        assert!(points
            .iter()
            .any(|point| point.year == 2025 && point.currency == "USD" && point.amount == 2.0));
    }

    #[test]
    fn legacy_analytical_signs_and_type_filter_are_preserved() {
        let temp = tempfile::tempdir().unwrap();
        let directory = temp.path().join("data/2024");
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("summary.csv"),
            "type,category,currency,amount\nexpense,food,EUR,-7\nincome,food,EUR,12\n",
        )
        .unwrap();

        let all = analyze(temp.path(), "category", &analysis::Filters::new()).unwrap();
        assert_eq!(all.len(), 2);
        assert!(all
            .iter()
            .any(|point| point.kind == "expense" && point.amount == -7.0));
        assert!(all
            .iter()
            .any(|point| point.kind == "income" && point.amount == 12.0));
        let only_income = analyze(
            temp.path(),
            "category",
            &[("type".into(), vec!["income".into()])].into(),
        )
        .unwrap();
        assert_eq!(only_income.len(), 1);
        assert_eq!(only_income[0].kind, "income");
        assert_eq!(only_income[0].amount, 12.0);
    }
}
