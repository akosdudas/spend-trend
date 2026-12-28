use crate::storage::data_home;
use serde_json::Value;
use tauri::State;

use super::AppState;

#[tauri::command]
pub fn app_info(state: State<'_, AppState>) -> Result<Value, String> {
    data_home::app_info(state.data_home.as_deref())
}
