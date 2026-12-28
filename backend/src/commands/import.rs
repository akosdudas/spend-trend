use crate::{
    application::import as import_application,
    domain::{
        profile::{BankProfile, CategoryRule, ImportResult},
        transaction::Transaction,
    },
};
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn import_csv(
    profile_name: String,
    bytes: Vec<u8>,
    state: State<'_, AppState>,
) -> Result<ImportResult, String> {
    import_application::import_csv(state.home()?, &profile_name, &bytes)
}

#[tauri::command]
pub fn commit_rows(rows: Vec<Transaction>, state: State<'_, AppState>) -> Result<(), String> {
    import_application::commit_rows(state.home()?, rows)
}

#[tauri::command]
pub fn load_profiles(state: State<'_, AppState>) -> Result<Vec<BankProfile>, String> {
    crate::storage::config::load_profiles(state.home()?)
}

#[tauri::command]
pub fn save_profiles(profiles: Vec<BankProfile>, state: State<'_, AppState>) -> Result<(), String> {
    import_application::save_profiles(state.home()?, &profiles)
}

#[tauri::command]
pub fn load_rules(state: State<'_, AppState>) -> Result<Vec<CategoryRule>, String> {
    crate::storage::config::load_rules(state.home()?, true)
}

#[tauri::command]
pub fn save_rules(rules: Vec<CategoryRule>, state: State<'_, AppState>) -> Result<(), String> {
    import_application::save_rules(state.home()?, &rules)
}
