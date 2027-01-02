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
            commands::bulk_edit::preview_bulk_conversion,
            commands::bulk_edit::apply_bulk_edit,
            commands::years::list_years,
            commands::years::load_year,
            commands::years::save_year,
            commands::years::load_summary,
            commands::years::summary_warnings,
            commands::import::load_profiles,
            commands::import::save_profiles,
            commands::import::test_bank_profile,
            commands::import::load_rules,
            commands::import::save_rules,
            commands::import::delete_rule,
            commands::config::load_group_editor,
            commands::config::load_global_groups,
            commands::config::save_global_groups,
            commands::config::assign_groups,
            commands::config::add_category,
            commands::config::remove_category,
            commands::config::copy_previous_categories,
            commands::config::group_suggestion,
            commands::years::rename_category,
            commands::config::load_views,
            commands::config::save_views,
            commands::config::load_settings,
            commands::config::save_settings,
            commands::import::import_csv,
            commands::import::import_csv_file,
            commands::import::detect_opposite_pairs,
            commands::import::suggest_import_profile,
            commands::import::choose_import_files,
            commands::import::commit_rows,
            commands::import::load_staged_draft,
            commands::import::save_staged_draft,
            commands::import::clear_staged_draft,
            commands::years::lock_year,
            commands::years::unlock_year,
            commands::years::split_transaction,
            commands::years::preview_split_amount,
            commands::config::apply_rule_to_staged,
            commands::config::count_rule_matches,
            commands::config::rule_pattern_suggestion,
            commands::analysis::analyze,
            commands::analysis::analysis_filter_options,
        ])
        .run(tauri::generate_context!())
        .expect("error while running spend-trend");
}
