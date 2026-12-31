use crate::application::years as year_application;
use crate::domain::{summary::HistoricalSummary, transaction::Transaction};
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn list_years(state: State<'_, AppState>) -> Result<Vec<year_application::YearInfo>, String> {
    year_application::list_years(state.home()?)
}

#[tauri::command]
pub fn load_year(year: i32, state: State<'_, AppState>) -> Result<Vec<Transaction>, String> {
    year_application::load_year(state.home()?, year)
}

#[tauri::command]
pub fn save_year(
    year: i32,
    base_rows: Vec<Transaction>,
    rows: Vec<Transaction>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    year_application::save_year(state.home()?, year, &base_rows, rows)
}

#[tauri::command]
pub fn load_summary(
    year: i32,
    state: State<'_, AppState>,
) -> Result<Vec<HistoricalSummary>, String> {
    year_application::load_summary(state.home()?, year)
}

#[tauri::command]
pub fn summary_warnings(year: i32, state: State<'_, AppState>) -> Result<Vec<String>, String> {
    year_application::summary_warnings(state.home()?, year)
}

#[tauri::command]
pub fn lock_year(year: i32, state: State<'_, AppState>) -> Result<(), String> {
    year_application::lock_year(state.home()?, year)
}

#[tauri::command]
pub fn rename_category(
    year: i32,
    kind: String,
    from: String,
    to: String,
    update_matching_rules: bool,
    base_rows: Vec<Transaction>,
    base_categories: crate::domain::categories::YearCategories,
    base_rules: Vec<crate::domain::profile::CategoryRule>,
    base_rules_revision: String,
    state: State<'_, AppState>,
) -> Result<crate::application::config::RuleSet, String> {
    year_application::rename_category(
        state.home()?,
        year,
        &kind,
        &from,
        &to,
        update_matching_rules,
        &base_rows,
        &base_categories,
        &base_rules,
        &base_rules_revision,
    )
}

#[tauri::command]
pub fn unlock_year(year: i32, state: State<'_, AppState>) -> Result<(), String> {
    year_application::unlock_year(state.home()?, year)
}

#[tauri::command]
pub fn split_transaction(
    year: i32,
    base_rows: Vec<Transaction>,
    rows: Vec<Transaction>,
    row_index: usize,
    split_amount: String,
    split_category: String,
    state: State<'_, AppState>,
) -> Result<Vec<Transaction>, String> {
    year_application::split_transaction(
        state.home()?,
        year,
        &base_rows,
        rows,
        row_index,
        &split_amount,
        split_category,
    )
}

#[tauri::command]
pub fn preview_split_amount(
    original_amount: String,
    split_amount: String,
) -> Result<year_application::SplitPreview, String> {
    year_application::preview_split_amount(&original_amount, &split_amount)
}
