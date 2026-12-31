pub mod analysis;
pub mod app;
pub mod bulk_edit;
pub mod config;
pub mod import;
pub mod years;

use std::path::{Path, PathBuf};

#[derive(Clone)]
pub struct AppState {
    pub data_home: Option<PathBuf>,
}

impl AppState {
    pub fn home(&self) -> Result<&Path, String> {
        self.data_home.as_deref().ok_or_else(|| {
            "No data home is configured. Pass --data-dir <path>, set SPEND_TREND_HOME, or write the data folder path to the app support pointer file.".to_string()
        })
    }
}
