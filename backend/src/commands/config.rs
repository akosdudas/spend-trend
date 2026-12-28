use crate::{
    application::config as config_application,
    domain::groups::{GroupEditor, GroupMap},
    storage::config as config_storage,
};
use serde_json::Value;
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn load_groups(state: State<'_, AppState>) -> Result<GroupMap, String> {
    config_storage::load_groups(state.home()?)
}

#[tauri::command]
pub fn save_groups(groups: GroupMap, state: State<'_, AppState>) -> Result<(), String> {
    config_storage::save_groups(state.home()?, &groups)
}

#[tauri::command]
pub fn load_group_editor(state: State<'_, AppState>) -> Result<GroupEditor, String> {
    config_application::load_group_editor(state.home()?)
}

#[tauri::command]
pub fn save_group_editor(groups: Value, state: State<'_, AppState>) -> Result<GroupEditor, String> {
    config_application::save_group_editor(state.home()?, &groups)
}

#[tauri::command]
pub fn load_views(state: State<'_, AppState>) -> Result<Value, String> {
    config_storage::load_views(state.home()?)
}

#[tauri::command]
pub fn save_views(views: Value, state: State<'_, AppState>) -> Result<(), String> {
    config_storage::save_views(state.home()?, &views)
}

#[tauri::command]
pub fn load_settings(state: State<'_, AppState>) -> Result<Value, String> {
    config_storage::load_settings(state.home()?)
}

#[tauri::command]
pub fn save_settings(settings: Value, state: State<'_, AppState>) -> Result<(), String> {
    config_storage::save_settings(state.home()?, &settings)
}

#[tauri::command]
pub fn apply_rule_to_staged(
    pattern: String,
    kind: String,
    category: Option<String>,
    save_rule: bool,
    rows: Vec<crate::domain::transaction::Transaction>,
    state: State<'_, AppState>,
) -> Result<config_application::ApplyRuleResult, String> {
    config_application::apply_rule_to_staged(
        state.home()?,
        &rows,
        &pattern,
        &kind,
        category,
        save_rule,
    )
}

#[tauri::command]
pub fn count_rule_matches(
    year: i32,
    pattern: String,
    staged: Vec<crate::domain::transaction::Transaction>,
    state: State<'_, AppState>,
) -> Result<config_application::RuleMatchCounts, String> {
    config_application::count_rule_matches(state.home()?, year, &pattern, &staged)
}

#[tauri::command]
pub fn rule_pattern_suggestion(description: String) -> String {
    config_application::rule_pattern_suggestion(&description)
}
