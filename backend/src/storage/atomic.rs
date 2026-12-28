use std::{fs, io::Write, path::Path};

pub fn write(path: &Path, contents: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("Target has no parent directory")?;
    fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let mut temporary = tempfile::NamedTempFile::new_in(dir).map_err(|error| error.to_string())?;
    temporary
        .write_all(contents)
        .map_err(|error| error.to_string())?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    temporary
        .persist(path)
        .map_err(|error| error.error.to_string())?;
    Ok(())
}
