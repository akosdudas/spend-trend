use std::{
    fs,
    io::{ErrorKind, Write},
    path::Path,
    thread,
    time::Duration,
};

// The data home may live in a synced folder, where a file can be briefly locked or half-written.
const ATTEMPTS: u32 = 5;
const DELAY: Duration = Duration::from_millis(200);

fn retry<T>(mut operation: impl FnMut() -> Result<T, String>) -> Result<T, String> {
    for _ in 1..ATTEMPTS {
        if let Ok(value) = operation() {
            return Ok(value);
        }
        thread::sleep(DELAY);
    }
    operation()
}

pub fn read<T>(
    path: &Path,
    parse: impl Fn(&[u8]) -> Result<T, String>,
) -> Result<Option<T>, String> {
    retry(|| match fs::read(path) {
        Ok(bytes) => parse(&bytes)
            .map(Some)
            .map_err(|error| format!("{}: {error}", path.display())),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("{}: {error}", path.display())),
    })
}

pub fn write(path: &Path, contents: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("Target has no parent directory")?;
    fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let mut name = path
        .file_name()
        .ok_or("Target has no file name")?
        .to_owned();
    name.push(".new");
    let temporary = dir.join(name);
    let mut file = fs::File::create(&temporary).map_err(|error| error.to_string())?;
    file.write_all(contents)
        .map_err(|error| error.to_string())?;
    file.sync_all().map_err(|error| error.to_string())?;
    drop(file);
    retry(|| fs::rename(&temporary, path).map_err(|error| format!("{}: {error}", path.display())))
}

#[cfg(test)]
mod tests {
    use super::{read, write};
    use std::{cell::Cell, fs};

    #[test]
    fn write_replaces_the_target_and_leaves_no_new_file_behind() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("file.csv");
        fs::write(temp.path().join("file.csv.new"), "leftover from a crash").unwrap();
        write(&path, b"one").unwrap();
        write(&path, b"two").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"two");
        assert!(!temp.path().join("file.csv.new").exists());
    }

    #[test]
    fn read_retries_until_the_content_parses_and_reports_missing_files() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("file");
        assert_eq!(read(&path, |_| Ok(())).unwrap(), None);

        fs::write(&path, "content").unwrap();
        let attempts = Cell::new(0);
        let result = read(&path, |_| {
            attempts.set(attempts.get() + 1);
            if attempts.get() < 3 {
                Err("half-written".into())
            } else {
                Ok(attempts.get())
            }
        });
        assert_eq!(result.unwrap(), Some(3));
    }
}
