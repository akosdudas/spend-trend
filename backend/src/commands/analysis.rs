use crate::application::analysis as analysis_application;
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn analyze(
    group_by: String,
    filters: crate::domain::analysis::Filters,
    state: State<'_, AppState>,
) -> Result<Vec<crate::domain::analysis::Point>, String> {
    analysis_application::analyze(state.home()?, &group_by, &filters)
}

#[tauri::command]
pub fn analysis_filter_options(
    state: State<'_, AppState>,
) -> Result<crate::domain::analysis::FilterOptions, String> {
    analysis_application::filter_options(state.home()?)
}
