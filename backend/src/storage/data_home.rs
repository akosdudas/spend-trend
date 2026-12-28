use serde_json::{json, Value};
use std::{
    env, fs,
    path::{Component, Path, PathBuf},
};

const REPO_ROOT: &str = env!("CARGO_MANIFEST_DIR");

pub fn pointer_file() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    #[cfg(target_os = "macos")]
    {
        Some(home.join("Library/Application Support/spend-trend/location"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        Some(home.join(".spend-trend/location"))
    }
}

fn legacy_pointer_file() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    #[cfg(target_os = "macos")]
    {
        Some(home.join("Library/Application Support/spend-trends/location"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        Some(home.join(".spend-trends/location"))
    }
}

pub fn resolve_home() -> Option<PathBuf> {
    let args: Vec<String> = env::args().collect();
    let cli = args
        .windows(2)
        .find(|pair| pair[0] == "--data-dir")
        .map(|pair| pair[1].clone());
    let candidate = cli
        .or_else(|| env::var("SPEND_TREND_HOME").ok())
        .or_else(|| env::var("SPENDTRENDS_HOME").ok())
        .or_else(|| pointer_file().and_then(|path| fs::read_to_string(path).ok()))
        .or_else(|| legacy_pointer_file().and_then(|path| fs::read_to_string(path).ok()))?;
    let raw = PathBuf::from(candidate.trim());
    let absolute = if raw.is_absolute() {
        raw
    } else {
        env::current_dir().ok()?.join(raw)
    };
    let resolved = resolve_path(&absolute);
    let manifest = PathBuf::from(REPO_ROOT);
    let repo_path = manifest.parent().unwrap_or(manifest.as_path());
    let repo = repo_path
        .canonicalize()
        .unwrap_or_else(|_| PathBuf::from(repo_path));
    if resolved == repo || resolved.starts_with(&repo) {
        return None;
    }
    Some(resolved)
}

fn normalize_path(path: &Path) -> PathBuf {
    let mut output = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                output.pop();
            }
            other => output.push(other.as_os_str()),
        }
    }
    output
}

fn resolve_path(path: &Path) -> PathBuf {
    let normalized = normalize_path(path);
    let mut ancestor = normalized.as_path();
    let mut suffix = Vec::new();
    while !ancestor.exists() {
        if let Some(name) = ancestor.file_name() {
            suffix.push(name.to_os_string());
        }
        match ancestor.parent() {
            Some(parent) => ancestor = parent,
            None => return normalized,
        }
    }
    let mut output = ancestor
        .canonicalize()
        .unwrap_or_else(|_| PathBuf::from(ancestor));
    for component in suffix.iter().rev() {
        output.push(component);
    }
    normalize_path(&output)
}

pub fn ensure_layout(home: &Path) -> Result<(), String> {
    fs::create_dir_all(home.join("config")).map_err(|error| error.to_string())?;
    fs::create_dir_all(home.join("data")).map_err(|error| error.to_string())?;
    Ok(())
}

pub fn app_info(home: Option<&Path>) -> Result<Value, String> {
    match home {
        Some(path) => {
            ensure_layout(path)?;
            Ok(json!({"dataHome":path.display().to_string(),"configured":true}))
        }
        None => Ok(json!({
            "dataHome": Value::Null,
            "configured": false,
            "pointerFile": pointer_file().map(|path| path.display().to_string())
        })),
    }
}
