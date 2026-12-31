use crate::domain::{
    bulk_edit::{self, BulkConversionPreview, BulkEditOperation},
    transaction::Transaction,
};

#[tauri::command]
pub fn preview_bulk_conversion(
    rows: Vec<Transaction>,
    source_currency: String,
    target_currency: String,
    rate: String,
    direction: String,
    keep_original_in_notes: bool,
) -> Result<Vec<BulkConversionPreview>, String> {
    bulk_edit::preview_conversion(
        &rows,
        &source_currency,
        &target_currency,
        &rate,
        &direction,
        keep_original_in_notes,
    )
}

#[tauri::command]
pub fn apply_bulk_edit(
    rows: Vec<Transaction>,
    indexes: Vec<usize>,
    operation: BulkEditOperation,
) -> Result<Vec<Transaction>, String> {
    bulk_edit::apply(&rows, &indexes, &operation)
}
