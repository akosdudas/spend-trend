mod application;
mod commands;
mod domain;
mod storage;

pub fn run() {
    let state = commands::AppState {
        data_home: storage::data_home::resolve_home(),
    };
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::years::list_years,
            commands::years::load_year,
            commands::years::save_year,
            commands::years::load_summary,
            commands::years::summary_warnings,
            commands::import::load_profiles,
            commands::import::save_profiles,
            commands::import::load_rules,
            commands::import::save_rules,
            commands::config::load_groups,
            commands::config::save_groups,
            commands::config::load_group_editor,
            commands::config::save_group_editor,
            commands::config::load_views,
            commands::config::save_views,
            commands::config::load_settings,
            commands::config::save_settings,
            commands::import::import_csv,
            commands::import::commit_rows,
            commands::years::close_year,
            commands::years::reopen_year,
            commands::years::split_transaction,
            commands::config::apply_rule_to_staged,
            commands::config::count_rule_matches,
            commands::config::rule_pattern_suggestion,
            commands::analysis::analyze,
        ])
        .run(tauri::generate_context!())
        .expect("error while running spend-trend");
}
