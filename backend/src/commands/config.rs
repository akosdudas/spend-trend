use crate::{
    application::{
        config as config_application,
        grouping::{GroupCatalog, GroupView},
    },
    domain::{categories::YearCategories, groups::GroupAssignment},
    storage::config as config_storage,
};
use serde_json::Value;
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn load_group_editor(year: i32, state: State<'_, AppState>) -> Result<GroupView, String> {
    config_application::load_group_editor(state.home()?, year)
}

#[tauri::command]
pub fn assign_groups(
    year: i32,
    assignments: Vec<GroupAssignment>,
    expected_categories: YearCategories,
    catalog_revision: String,
    state: State<'_, AppState>,
) -> Result<GroupView, String> {
    config_application::assign_groups(
        state.home()?,
        year,
        &assignments,
        &expected_categories,
        &catalog_revision,
    )
}

#[tauri::command]
pub fn load_global_groups(state: State<'_, AppState>) -> Result<GroupCatalog, String> {
    config_application::load_global_groups(state.home()?)
}

#[tauri::command]
pub fn save_global_groups(
    names: Vec<String>,
    expected_revision: String,
    state: State<'_, AppState>,
) -> Result<GroupCatalog, String> {
    config_application::save_global_groups(state.home()?, &names, &expected_revision)
}

#[tauri::command]
pub fn remove_category(
    year: i32,
    kind: String,
    category: String,
    expected_categories: YearCategories,
    state: State<'_, AppState>,
) -> Result<GroupView, String> {
    config_application::remove_category(state.home()?, year, &kind, &category, &expected_categories)
}

#[tauri::command]
pub fn add_category(
    year: i32,
    kind: String,
    category: String,
    expected_categories: YearCategories,
    state: State<'_, AppState>,
) -> Result<GroupView, String> {
    config_application::add_category(state.home()?, year, &kind, &category, &expected_categories)
}

#[tauri::command]
pub fn copy_previous_categories(
    year: i32,
    expected_categories: YearCategories,
    state: State<'_, AppState>,
) -> Result<GroupView, String> {
    config_application::copy_previous_categories(state.home()?, year, &expected_categories)
}

#[tauri::command]
pub fn group_suggestion(
    year: i32,
    category: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    config_application::group_suggestion(state.home()?, year, &category)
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
    expected_revision: String,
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
        &expected_revision,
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
