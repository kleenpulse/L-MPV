//! Switches for upstream features that download code and run it. Each
//! feature reads its switch at every entry point, so changing a value here
//! is the only change needed.

/// GitHub repository (`owner/name`) whose releases the self-updater may
/// install. `None` turns the updater off: it makes no request, stages
/// nothing and never runs the apply script.
///
/// Set this only to a repository whose releases you control. The updater
/// trusts a `checksums.json` published in the same release as the files it
/// replaces, so whoever can publish there can replace this executable.
pub const UPDATE_REPO: Option<&str> = None;

/// Error code the interface maps to a translated message.
pub const UPDATES_DISABLED: &str = "UPDATES_DISABLED";

/// The repository updates come from, or the "updates are off" error.
pub fn update_repo() -> Result<&'static str, String> {
    UPDATE_REPO.ok_or_else(|| UPDATES_DISABLED.to_string())
}
