/* =============================================================================
   TEST SUPPORT
   -----------------------------------------------------------------------------
   Helpers shared by the Rust test modules. Compiled only for `cargo test`.

   WHY SCRATCHDIR EXISTS. Tests used to make their own folders under the
   system Temp folder and delete them with a `let _ = remove_dir_all(..)` on
   their last line. That line never ran when an assertion failed, its errors
   were thrown away, and several tests had no such line at all. By 2026-12-07
   about 340 of these folders had piled up in Temp. A ScratchDir deletes its
   folder when it goes out of scope, which happens whether the test passes or
   panics, and a delete that fails is a test failure rather than a silence.

   Every test that needs a folder on disk gets one from here. The check
   `rust tests make temp folders only through ScratchDir` keeps it that way.
   ========================================================================== */

use std::path::{Path, PathBuf};

/// Every folder a ScratchDir makes starts with this, so a leftover is easy to
/// spot (and to count) in Temp.
pub const PREFIX: &str = "srbk-test-";

/// A folder of the test's own under the system Temp folder, deleted with
/// everything in it when the value is dropped.
///
/// Derefs to `Path`, so `dir.join(..)` and `&dir` work where a path is wanted.
/// Keep it in a named binding for as long as the folder is used:
/// `scratch("x").join("a")` drops (and deletes) the folder on that same line.
pub struct ScratchDir(PathBuf);

impl ScratchDir {
    /// A new, empty folder. The process id and a nanosecond stamp make the name
    /// unique, so tests running at the same time never share one.
    pub fn new(tag: &str) -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("{PREFIX}{tag}-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        ScratchDir(dir)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl std::ops::Deref for ScratchDir {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

impl AsRef<Path> for ScratchDir {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}

impl Drop for ScratchDir {
    fn drop(&mut self) {
        /* Windows can hold a file for a moment after its last handle closes
           (antivirus, the search indexer, SQLite's WAL), so a few short
           retries before giving up. */
        let mut last = None;
        for _ in 0..20 {
            match std::fs::remove_dir_all(&self.0) {
                Ok(()) => return,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
                Err(e) => last = Some(e),
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let message = format!("could not delete test folder {}: {:?}", self.0.display(), last);
        // Panicking while already unwinding aborts the whole test run, so a
        // failing test only reports it; a passing one fails on it.
        if std::thread::panicking() {
            eprintln!("{message}");
        } else {
            panic!("{message}");
        }
    }
}

/// Shorthand for `ScratchDir::new`.
pub fn scratch(tag: &str) -> ScratchDir {
    ScratchDir::new(tag)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scratch_folder_is_gone_once_the_test_is_done_with_it() {
        let dir = scratch("self-check");
        let path = dir.to_path_buf();
        std::fs::create_dir_all(path.join("a/b")).unwrap();
        std::fs::write(path.join("a/b/file.txt"), b"x").unwrap();
        assert!(path.exists());
        drop(dir);
        assert!(!path.exists(), "the scratch folder outlived its test");
    }

    #[test]
    fn a_scratch_folder_is_gone_even_when_the_test_fails() {
        let mut seen = None;
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let dir = scratch("self-check-panic");
            std::fs::write(dir.join("file.txt"), b"x").unwrap();
            seen = Some(dir.to_path_buf());
            panic!("a failing assertion");
        }));
        assert!(result.is_err());
        let path = seen.expect("the closure ran");
        assert!(!path.exists(), "a failing test left its scratch folder behind");
    }

    #[test]
    fn a_folder_the_test_already_deleted_is_not_an_error() {
        let dir = scratch("self-check-gone");
        std::fs::remove_dir_all(dir.path()).unwrap();
        drop(dir);
    }
}
