//! Switches for the two upstream features that download code and run it.
//! Both are off in this fork. Each feature reads its switch at every entry
//! point, so turning one on here is the only change needed.

/// GitHub repository (`owner/name`) whose releases the self-updater may
/// install. `None` turns the updater off: it makes no request, stages
/// nothing and never runs the apply script.
///
/// Set this only to a repository whose releases you control. The updater
/// trusts a `checksums.json` published in the same release as the files it
/// replaces, so whoever can publish there can replace this executable.
///
/// The updater still looks for a release asset named `l-mpv.exe`, upstream's
/// name. This fork's release workflow publishes `Aura.exe`, so make the two
/// agree before setting a repository here.
pub const UPDATE_REPO: Option<&str> = None;

/// Whether the AI-upscale runtime (AnimeJaNai bridge, TensorRT, DirectML,
/// the FP16 converter) may be downloaded. The archives come from upstream's
/// `inference-v1` release, a tag its owner can republish at any time, and
/// the tools inside are executed.
pub const UPSCALE_RUNTIME_DOWNLOADS: bool = false;

/// Error codes the interface maps to a translated message.
pub const UPDATES_DISABLED: &str = "UPDATES_DISABLED";
pub const UPSCALE_DOWNLOADS_DISABLED: &str = "UPSCALE_DOWNLOADS_DISABLED";

/// The repository updates come from, or the "updates are off" error.
pub fn update_repo() -> Result<&'static str, String> {
    UPDATE_REPO.ok_or_else(|| UPDATES_DISABLED.to_string())
}
