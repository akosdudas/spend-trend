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
    rows: Vec<Transaction>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    year_application::save_year(state.home()?, year, rows)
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
pub fn close_year(year: i32, state: State<'_, AppState>) -> Result<(), String> {
    year_application::close_year(state.home()?, year)
}

#[tauri::command]
pub fn reopen_year(year: i32, state: State<'_, AppState>) -> Result<(), String> {
    year_application::reopen_year(state.home()?, year)
}

#[tauri::command]
pub fn split_transaction(
    year: i32,
    rows: Vec<Transaction>,
    row_index: usize,
    split_amount: String,
    split_category: String,
    state: State<'_, AppState>,
) -> Result<Vec<Transaction>, String> {
    year_application::split_transaction(
        state.home()?,
        year,
        rows,
        row_index,
        &split_amount,
        split_category,
    )
}
