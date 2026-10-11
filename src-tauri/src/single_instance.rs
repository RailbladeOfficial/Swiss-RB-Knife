/* =============================================================================
   ONE COPY OF THE APP AT A TIME
   -----------------------------------------------------------------------------
   Two copies of the installed app would share one data folder with nothing
   coordinating them: each holds its own picture of settings, boards and timers
   in memory, and whichever saves last silently overwrites the other. They would
   also both try to listen on the same agent pipe. So a second launch does not
   open a second window: it brings the one already running to the front and
   quits.

   A named mutex is the claim. Windows releases it when the process that made it
   ends, however it ends, so a crash can never leave the app refusing to start.

   A DEV BUILD CLAIMS A DIFFERENT NAME. A dev build and an installed one are
   meant to run side by side (separate data folders, separate agent pipes), so
   each is limited to one copy of itself and neither blocks the other.

   THE IMPORT RESTART. Applying a data import restarts the app, and the new
   process starts while the old one is still on its way out, holding the claim.
   restart_for_import sets RESTART_ENV just before it relaunches; a process
   started with it waits for the claim to come free rather than treating the
   old one as a second copy and quitting, which would have left no app at all.
   ========================================================================== */

#[cfg(windows)]
use windows::core::{BOOL, PCWSTR, PWSTR};
#[cfg(windows)]
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, HANDLE, HWND, LPARAM,
};
#[cfg(windows)]
use windows::Win32::System::Threading::{
    CreateMutexW, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    SetForegroundWindow, ShowWindow, SW_RESTORE,
};

/// Set by restart_for_import for the process it relaunches. See the header.
pub const RESTART_ENV: &str = "SRBK_RESTARTING_FOR_IMPORT";

/// How long a relaunched process waits for the old one to let go.
const RESTART_WAIT: std::time::Duration = std::time::Duration::from_secs(15);

#[cfg(not(debug_assertions))]
const MUTEX_NAME: &str = r"Local\swiss-rb-knife.single-instance";
#[cfg(debug_assertions)]
const MUTEX_NAME: &str = r"Local\swiss-rb-knife.single-instance.dev";

/// The running copy's window title, which is how its window is found. Matches
/// tauri.conf.json, and the "(dev)" title setup() gives a debug build.
#[cfg(not(debug_assertions))]
const WINDOW_TITLE: &str = "Swiss RB Knife";
#[cfg(debug_assertions)]
const WINDOW_TITLE: &str = "Swiss RB Knife (dev)";

/// True when this process may run. False means another copy already is: its
/// window has been brought forward and this process should exit without
/// starting anything.
#[cfg(windows)]
pub fn claim() -> bool {
    // Read once and cleared, so a later restart of this process is judged on
    // its own reason rather than inheriting this one.
    let restarting = std::env::var_os(RESTART_ENV).is_some();
    std::env::remove_var(RESTART_ENV);

    let wait = if restarting { RESTART_WAIT } else { std::time::Duration::ZERO };
    if claim_named(MUTEX_NAME, wait) {
        return true;
    }
    focus_running_copy();
    false
}

#[cfg(not(windows))]
pub fn claim() -> bool {
    true
}

/// Takes the named claim, retrying for up to `wait`. The handle is kept open
/// for the life of the process on purpose: closing it is what gives it up.
#[cfg(windows)]
fn claim_named(name: &str, wait: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + wait;
    loop {
        match try_claim(name) {
            Claim::Taken(_handle) => return true,
            /* Fails open. Something odd about the mutex itself is no reason to
               stop the app starting; the guard exists to stop a second copy,
               not to be a second way for the app to fail to open. */
            Claim::Error => return true,
            Claim::Held if std::time::Instant::now() >= deadline => return false,
            Claim::Held => std::thread::sleep(std::time::Duration::from_millis(100)),
        }
    }
}

#[cfg(windows)]
enum Claim {
    Taken(#[allow(dead_code)] HANDLE),
    Held,
    Error,
}

#[cfg(windows)]
fn try_claim(name: &str) -> Claim {
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        match CreateMutexW(None, false, PCWSTR(wide.as_ptr())) {
            Ok(handle) => {
                // Opening an existing mutex succeeds too; only the last error
                // says whether this call made it or found it.
                if GetLastError() == ERROR_ALREADY_EXISTS {
                    let _ = CloseHandle(handle);
                    Claim::Held
                } else {
                    Claim::Taken(handle)
                }
            }
            Err(err) if err.code() == ERROR_ACCESS_DENIED.to_hresult() => Claim::Held,
            Err(err) => {
                eprintln!("[single-instance] could not create the instance mutex: {err}");
                Claim::Error
            }
        }
    }
}

/// Restores and raises the running copy's window. Best effort: if it cannot be
/// found, this launch still quits rather than opening a second copy.
#[cfg(windows)]
fn focus_running_copy() {
    let Ok(own_exe) = std::env::current_exe() else { return };
    let mut search = Search { own_exe, own_pid: std::process::id(), found: None };
    unsafe {
        // Returns an error when the callback stops it early, which is the
        // success case here.
        let _ = EnumWindows(Some(visit_window), LPARAM(&mut search as *mut Search as isize));
        if let Some(hwnd) = search.found {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = SetForegroundWindow(hwnd);
        }
    }
}

#[cfg(windows)]
struct Search {
    own_exe: std::path::PathBuf,
    own_pid: u32,
    found: Option<HWND>,
}

#[cfg(windows)]
unsafe extern "system" fn visit_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let search = &mut *(lparam.0 as *mut Search);
    if !IsWindowVisible(hwnd).as_bool() {
        return BOOL(1);
    }
    let mut buf = [0u16; 256];
    let len = GetWindowTextW(hwnd, &mut buf);
    if len <= 0 || String::from_utf16_lossy(&buf[..len as usize]) != WINDOW_TITLE {
        return BOOL(1);
    }
    /* The title alone is not enough: a File Explorer window open on a folder
       called "Swiss RB Knife" has that title too. The window must belong to
       another process running this same exe. */
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if pid == 0 || pid == search.own_pid {
        return BOOL(1);
    }
    match process_exe(pid) {
        Some(exe) if same_path(&exe, &search.own_exe) => {
            search.found = Some(hwnd);
            BOOL(0)
        }
        _ => BOOL(1),
    }
}

#[cfg(windows)]
fn process_exe(pid: u32) -> Option<std::path::PathBuf> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let result = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        result.ok()?;
        Some(String::from_utf16_lossy(&buf[..len as usize]).into())
    }
}

/// Windows paths compare without regard to case.
fn same_path(a: &std::path::Path, b: &std::path::Path) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// A name no running app uses, so the tests never touch the real claim.
    fn test_name(tag: &str) -> String {
        format!(r"Local\swiss-rb-knife.single-instance.test.{}.{tag}", std::process::id())
    }

    #[test]
    fn a_second_claim_is_refused_while_the_first_is_held() {
        let name = test_name("held");
        let Claim::Taken(first) = try_claim(&name) else { panic!("the first claim should be taken") };
        assert!(matches!(try_claim(&name), Claim::Held), "a second copy got its own claim");
        assert!(!claim_named(&name, std::time::Duration::ZERO), "a second copy was allowed to run");
        unsafe { let _ = CloseHandle(first); }
    }

    #[test]
    fn the_claim_comes_free_when_the_holder_lets_go() {
        let name = test_name("freed");
        let Claim::Taken(first) = try_claim(&name) else { panic!("the first claim should be taken") };
        unsafe { let _ = CloseHandle(first); }
        let Claim::Taken(again) = try_claim(&name) else { panic!("a claim nobody holds should be taken") };
        unsafe { let _ = CloseHandle(again); }
    }

    #[test]
    fn a_restarting_copy_waits_for_the_old_one_to_exit() {
        // The import restart: the new process starts while the old still holds it.
        let name = test_name("restart");
        let Claim::Taken(old) = try_claim(&name) else { panic!("the first claim should be taken") };
        let old_raw = old.0 as isize;
        let releaser = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(400));
            unsafe { let _ = CloseHandle(HANDLE(old_raw as *mut _)); }
        });
        assert!(claim_named(&name, std::time::Duration::from_secs(5)), "the relaunched copy gave up");
        releaser.join().unwrap();
    }

    #[test]
    fn dev_and_installed_builds_claim_different_names() {
        // They are meant to run side by side; see the header.
        assert!(MUTEX_NAME.starts_with(r"Local\swiss-rb-knife.single-instance"));
        #[cfg(debug_assertions)]
        assert!(MUTEX_NAME.ends_with(".dev") && WINDOW_TITLE.ends_with("(dev)"));
    }

    #[test]
    fn exe_paths_match_regardless_of_case() {
        assert!(same_path(
            std::path::Path::new(r"C:\Program Files\Swiss RB Knife\swiss-rb-knife.exe"),
            std::path::Path::new(r"c:\program files\swiss rb knife\SWISS-RB-KNIFE.EXE"),
        ));
    }
}
