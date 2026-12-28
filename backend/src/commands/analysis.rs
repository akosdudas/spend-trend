use crate::application::analysis as analysis_application;
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn analyze(
    group_by: String,
    state: State<'_, AppState>,
) -> Result<Vec<crate::domain::analysis::Point>, String> {
    analysis_application::analyze(state.home()?, &group_by)
}
