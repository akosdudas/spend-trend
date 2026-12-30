use crate::{
    application::import::{self as import_application, ImportPreview},
    domain::{profile::BankProfile, transaction::Transaction},
};
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn import_csv(
    profile_name: String,
    bytes: Vec<u8>,
    state: State<'_, AppState>,
) -> Result<ImportPreview, String> {
    import_application::import_csv(state.home()?, &profile_name, &bytes)
}

#[tauri::command]
pub fn test_bank_profile(
    profile: BankProfile,
    bytes: Vec<u8>,
    state: State<'_, AppState>,
) -> Result<ImportPreview, String> {
    import_application::test_profile(state.home()?, &profile, &bytes)
}

#[tauri::command]
pub fn import_csv_file(
    path: String,
    profile_name: String,
    state: State<'_, AppState>,
) -> Result<ImportPreview, String> {
    let bytes = std::fs::read(&path).map_err(|error| format!("Could not read {path}: {error}"))?;
    import_application::import_csv(state.home()?, &profile_name, &bytes)
}

#[tauri::command]
pub fn suggest_import_profile(
    path: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let bytes = std::fs::read(&path).map_err(|error| format!("Could not read {path}: {error}"))?;
    import_application::suggest_profile(state.home()?, &bytes)
}

#[tauri::command]
pub async fn choose_import_files(app: tauri::AppHandle) -> Vec<String> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog()
        .file()
        .add_filter("CSV", &["csv"])
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|path| path.into_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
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
pub fn load_rules(
    state: State<'_, AppState>,
) -> Result<crate::application::config::RuleSet, String> {
    crate::application::config::load_rule_set(state.home()?)
}

#[tauri::command]
pub fn save_rules(
    rules: Vec<crate::domain::profile::CategoryRule>,
    expected_revision: String,
    state: State<'_, AppState>,
) -> Result<crate::application::config::RuleSet, String> {
    crate::application::config::save_rule_set(state.home()?, &rules, &expected_revision)
}

#[tauri::command]
pub fn delete_rule(
    index: usize,
    expected_revision: String,
    state: State<'_, AppState>,
) -> Result<crate::application::config::RuleSet, String> {
    crate::application::config::delete_rule(state.home()?, index, &expected_revision)
}
