use crate::{
    application::import::{self as import_application, ImportPreview, OppositePairDetectionResult},
    domain::{profile::BankProfile, staged::StagedDraft, transaction::Transaction},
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
pub fn detect_opposite_pairs(
    rows: Vec<Transaction>,
    state: State<'_, AppState>,
) -> Result<OppositePairDetectionResult, String> {
    import_application::detect_opposite_pairs(state.home()?, &rows)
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
pub fn load_staged_draft(state: State<'_, AppState>) -> Result<StagedDraft, String> {
    crate::storage::staged::load(state.home()?)
}

#[tauri::command]
pub fn save_staged_draft(
    draft: StagedDraft,
    state: State<'_, AppState>,
) -> Result<(), String> {
    crate::storage::staged::save(state.home()?, &draft)
}

#[tauri::command]
pub fn clear_staged_draft(state: State<'_, AppState>) -> Result<(), String> {
    crate::storage::staged::clear(state.home()?)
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

#[cfg(test)]
mod tests {
    use super::detect_opposite_pairs;
    use crate::commands::AppState;
    use serde_json::json;

    #[test]
    fn detect_opposite_pairs_ipc_returns_skipped_rows_and_partner_records() {
        let temp = tempfile::tempdir().unwrap();
        crate::storage::config::save_settings(temp.path(), &json!({"autoSkipOppositePairs": true}))
            .unwrap();
        let app = tauri::test::mock_builder()
            .manage(AppState {
                data_home: Some(temp.path().to_path_buf()),
            })
            .invoke_handler(tauri::generate_handler![detect_opposite_pairs])
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let payment = json!({
            "date": "2027-01-01",
            "amount": "-100.00",
            "currency": "EUR",
            "type": "expense",
            "rawDescription": "Card payment",
            "category": "",
            "notes": ""
        });
        let refund = json!({
            "date": "2027-01-02",
            "amount": "100.00",
            "currency": "EUR",
            "type": "income",
            "rawDescription": "Refund",
            "category": "",
            "notes": ""
        });

        let response = tauri::test::get_ipc_response(
            &webview,
            tauri::webview::InvokeRequest {
                cmd: "detect_opposite_pairs".into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: "tauri://localhost".parse().unwrap(),
                body: tauri::ipc::InvokeBody::Json(json!({"rows": [payment, refund]})),
                headers: Default::default(),
                invoke_key: tauri::test::INVOKE_KEY.to_string(),
            },
        )
        .expect("detect_opposite_pairs IPC failed");
        let value = response.deserialize::<serde_json::Value>().unwrap();

        assert_eq!(value["pairs"], 1);
        assert_eq!(value["rows"][0]["type"], "skip");
        assert_eq!(value["rows"][1]["type"], "skip");
        assert_eq!(value["pairRecords"][0]["rawDescription"], "Refund");
        assert_eq!(value["pairRecords"][1]["rawDescription"], "Card payment");
    }
}
