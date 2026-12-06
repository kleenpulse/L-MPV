//! Ghosts: traces of how a film was watched, kept per film.
//!
//! A trace is a short list of what a viewer did and where (pauses, jumps back,
//! jumps ahead, where the viewing ended). The frontend records it and decides
//! what to show; this module names a film by its content, keeps the traces in
//! `data/ghosts/<film>.json`, and reads and writes the small files viewers
//! pass to each other.
//!
//! Everything that comes from the frontend or from a ghost file is treated as
//! untrusted: it is parsed into fixed shapes and every number, text and list
//! is brought inside its limits before it is stored or handed on.

use super::types::{get_data_dir, write_atomic};
use serde::{Deserialize, Serialize};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Part of every film id; change it only together with the id rule.
const FILM_ID_VERSION: &[u8] = b"aura-film-v1";
/// How much of each end of the file goes into the film id.
const FILM_ID_EDGE: u64 = 64 * 1024;
const FILM_ID_LEN: usize = 32;
const FILE_FORMAT: &str = "aura-ghost";
const FILE_VERSION: u32 = 1;
const FILE_EXTENSION: &str = "aura-ghost";
const MAX_FILE_BYTES: u64 = 1024 * 1024;
/// No film is longer than two days.
pub(super) const MAX_FILM_SEC: f64 = 172_800.0;
const MAX_PAUSE_SEC: f64 = 7.0 * 86_400.0;
const MAX_EVENTS: usize = 400;
/// Viewings kept per person and film; the oldest go first.
const MAX_SESSIONS: usize = 30;
const MAX_GUESTS: usize = 12;
const MAX_NAME_CHARS: usize = 40;
const MAX_ID_CHARS: usize = 40;
/// A day of film at one value per second, as base64.
const MAX_ENVELOPE_CHARS: usize = 120_000;
const MAX_OFFSET_SEC: f64 = 3600.0;

/// Serializes every change to the trace files.
static STORE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GhostEvent {
    /// "p" paused at `t` for `d` seconds; "r" at `t` jumped back to `to`; "s" at `t` jumped ahead to `to`.
    pub k: String,
    pub t: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub d: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GhostSession {
    pub id: String,
    /// When the viewing began, in milliseconds since 1970.
    pub started: f64,
    pub duration: f64,
    pub end: f64,
    pub played: f64,
    #[serde(default)]
    pub events: Vec<GhostEvent>,
}

/// Someone else's trace, added from a ghost file.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GhostGuest {
    pub id: String,
    pub name: String,
    pub added: f64,
    /// Seconds to add to the guest's times to get times in this copy of the film.
    pub offset: f64,
    /// True when the guest watched the very same file.
    pub exact: bool,
    #[serde(default)]
    pub sessions: Vec<GhostSession>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GhostFilmRef {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub duration: f64,
}

/// The file one viewer hands to another.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GhostFile {
    pub format: String,
    pub version: u32,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub made: f64,
    #[serde(default)]
    pub film: GhostFilmRef,
    /// Loudness of the film at one value per second, base64; lines up another copy of the film.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub envelope: Option<String>,
    #[serde(default)]
    pub sessions: Vec<GhostSession>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct GhostStore {
    #[serde(default)]
    own: Vec<GhostSession>,
    #[serde(default)]
    guests: Vec<GhostGuest>,
}

/// What is known about the film that is open.
#[derive(Debug, Serialize)]
pub struct GhostFilm {
    pub film_id: String,
    pub own: Vec<GhostSession>,
    pub guests: Vec<GhostGuest>,
}

pub(super) fn finite_in(value: f64, min: f64, max: f64) -> Option<f64> {
    (value.is_finite() && value >= min && value <= max).then_some(value)
}

pub(super) fn clean_id(id: &str) -> Option<String> {
    let ok = !id.is_empty()
        && id.len() <= MAX_ID_CHARS
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
    ok.then(|| id.to_string())
}

pub(super) fn is_film_id(id: &str) -> bool {
    id.len() == FILM_ID_LEN
        && id
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

/// One line of text with no control characters, at most `max` characters long.
pub(super) fn clean_text(text: &str, max: usize) -> String {
    text.chars()
        .filter(|ch| !ch.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(max)
        .collect()
}

fn clean_name(name: &str) -> String {
    clean_text(name, MAX_NAME_CHARS)
}

fn clean_event(event: &GhostEvent) -> Option<GhostEvent> {
    let t = finite_in(event.t, 0.0, MAX_FILM_SEC)?;
    match event.k.as_str() {
        "p" => Some(GhostEvent {
            k: "p".into(),
            t,
            d: Some(finite_in(event.d?, 0.0, f64::MAX)?.min(MAX_PAUSE_SEC)),
            to: None,
        }),
        "r" => {
            let to = finite_in(event.to?, 0.0, MAX_FILM_SEC)?;
            (to < t).then(|| GhostEvent {
                k: "r".into(),
                t,
                d: None,
                to: Some(to),
            })
        }
        "s" => {
            let to = finite_in(event.to?, 0.0, MAX_FILM_SEC)?;
            (to > t).then(|| GhostEvent {
                k: "s".into(),
                t,
                d: None,
                to: Some(to),
            })
        }
        _ => None,
    }
}

fn clean_session(session: &GhostSession) -> Option<GhostSession> {
    Some(GhostSession {
        id: clean_id(&session.id)?,
        started: finite_in(session.started, 0.0, 1e14)?,
        duration: finite_in(session.duration, 0.0, MAX_FILM_SEC)?,
        end: finite_in(session.end, 0.0, MAX_FILM_SEC)?,
        played: finite_in(session.played, 0.0, 1e8)?,
        events: session
            .events
            .iter()
            .filter_map(clean_event)
            .take(MAX_EVENTS)
            .collect(),
    })
}

/// Cleans a list of viewings, newest last, keeping at most `MAX_SESSIONS` of the newest.
fn clean_sessions(sessions: &[GhostSession]) -> Vec<GhostSession> {
    let mut clean: Vec<GhostSession> = Vec::new();
    for session in sessions.iter().filter_map(clean_session) {
        if !clean.iter().any(|kept| kept.id == session.id) {
            clean.push(session);
        }
    }
    clean.sort_by(|a, b| a.started.total_cmp(&b.started));
    let extra = clean.len().saturating_sub(MAX_SESSIONS);
    clean.drain(..extra);
    clean
}

fn clean_guest(guest: &GhostGuest) -> Option<GhostGuest> {
    let sessions = clean_sessions(&guest.sessions);
    if sessions.is_empty() {
        return None;
    }
    Some(GhostGuest {
        id: clean_id(&guest.id)?,
        name: clean_name(&guest.name),
        added: finite_in(guest.added, 0.0, 1e14)?,
        offset: finite_in(guest.offset, -MAX_OFFSET_SEC, MAX_OFFSET_SEC)?,
        exact: guest.exact,
        sessions,
    })
}

pub(super) fn clean_envelope(envelope: &Option<String>) -> Option<String> {
    let text = envelope.as_ref()?;
    let ok = !text.is_empty()
        && text.len() <= MAX_ENVELOPE_CHARS
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'='));
    ok.then(|| text.clone())
}

fn clean_file(file: &GhostFile) -> Result<GhostFile, String> {
    if file.format != FILE_FORMAT || file.version != FILE_VERSION {
        return Err("GhostFileInvalid".into());
    }
    let sessions = clean_sessions(&file.sessions);
    if sessions.is_empty() {
        return Err("GhostFileEmpty".into());
    }
    Ok(GhostFile {
        format: FILE_FORMAT.into(),
        version: FILE_VERSION,
        name: clean_name(&file.name),
        made: finite_in(file.made, 0.0, 1e14).unwrap_or(0.0),
        film: GhostFilmRef {
            id: if is_film_id(&file.film.id) {
                file.film.id.clone()
            } else {
                String::new()
            },
            duration: finite_in(file.film.duration, 0.0, MAX_FILM_SEC).unwrap_or(0.0),
        },
        envelope: clean_envelope(&file.envelope),
        sessions,
    })
}

/// Names a film by its size and both ends of the file, so a renamed or moved
/// file is still the same film and the whole file never has to be read.
pub fn film_id(path: &Path) -> Result<String, String> {
    let mut file = std::fs::File::open(path).map_err(|_| "GhostSourceUnavailable")?;
    let metadata = file.metadata().map_err(|_| "GhostSourceUnavailable")?;
    if !metadata.is_file() || metadata.len() == 0 {
        return Err("GhostSourceUnavailable".into());
    }
    let size = metadata.len();
    let mut hasher = blake3::Hasher::new();
    hasher.update(FILM_ID_VERSION);
    hasher.update(&size.to_le_bytes());

    let mut buffer = vec![0u8; FILM_ID_EDGE.min(size) as usize];
    file.read_exact(&mut buffer)
        .map_err(|_| "GhostSourceUnavailable")?;
    hasher.update(&buffer);
    if size > FILM_ID_EDGE {
        let tail = FILM_ID_EDGE.min(size - FILM_ID_EDGE);
        file.seek(SeekFrom::End(-(tail as i64)))
            .map_err(|_| "GhostSourceUnavailable")?;
        buffer.truncate(tail as usize);
        file.read_exact(&mut buffer)
            .map_err(|_| "GhostSourceUnavailable")?;
        hasher.update(&buffer);
    }
    Ok(hasher.finalize().to_hex()[..FILM_ID_LEN].to_string())
}

fn store_path(dir: &Path, film: &str) -> Result<PathBuf, String> {
    if !is_film_id(film) {
        return Err("GhostFilmId".into());
    }
    Ok(dir.join(format!("{film}.json")))
}

/// Reads a film's traces. A missing or unreadable file is an empty store.
fn load_store(dir: &Path, film: &str) -> Result<GhostStore, String> {
    let path = store_path(dir, film)?;
    let store = std::fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<GhostStore>(&content).ok())
        .unwrap_or_default();
    Ok(GhostStore {
        own: clean_sessions(&store.own),
        guests: store
            .guests
            .iter()
            .filter_map(clean_guest)
            .take(MAX_GUESTS)
            .collect(),
    })
}

fn save_store(dir: &Path, film: &str, store: &GhostStore) -> Result<(), String> {
    let path = store_path(dir, film)?;
    if store.own.is_empty() && store.guests.is_empty() {
        let _ = std::fs::remove_file(path);
        return Ok(());
    }
    let json = serde_json::to_vec(store).map_err(|e| format!("GhostStore: {e}"))?;
    write_atomic(&path, &json, false).map_err(|e| format!("GhostStore: {e}"))
}

fn change_store(
    dir: &Path,
    film: &str,
    change: impl FnOnce(&mut GhostStore) -> Result<(), String>,
) -> Result<(), String> {
    let _guard = STORE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut store = load_store(dir, film)?;
    change(&mut store)?;
    save_store(dir, film, &store)
}

fn upsert_session(dir: &Path, film: &str, session: &GhostSession) -> Result<(), String> {
    let session = clean_session(session).ok_or("GhostSessionInvalid")?;
    change_store(dir, film, |store| {
        store.own.retain(|kept| kept.id != session.id);
        store.own.push(session);
        store.own = clean_sessions(&store.own);
        Ok(())
    })
}

fn add_guest(dir: &Path, film: &str, guest: &GhostGuest) -> Result<(), String> {
    let guest = clean_guest(guest).ok_or("GhostGuestInvalid")?;
    change_store(dir, film, |store| {
        store.guests.retain(|kept| kept.id != guest.id);
        if store.guests.len() >= MAX_GUESTS {
            return Err("GhostTooMany".into());
        }
        store.guests.push(guest);
        Ok(())
    })
}

/// Removes one guest, or the viewer's own traces when `ghost` is "own".
fn remove_ghost(dir: &Path, film: &str, ghost: &str) -> Result<(), String> {
    change_store(dir, film, |store| {
        if ghost == "own" {
            store.own.clear();
        } else {
            store.guests.retain(|kept| kept.id != ghost);
        }
        Ok(())
    })
}

fn read_ghost_file(path: &Path) -> Result<GhostFile, String> {
    let metadata = std::fs::metadata(path).map_err(|_| "GhostFileUnreadable")?;
    if !metadata.is_file() {
        return Err("GhostFileUnreadable".into());
    }
    if metadata.len() > MAX_FILE_BYTES {
        return Err("GhostFileInvalid".into());
    }
    let content = std::fs::read_to_string(path).map_err(|_| "GhostFileInvalid")?;
    let file = serde_json::from_str::<GhostFile>(&content).map_err(|_| "GhostFileInvalid")?;
    clean_file(&file)
}

/// Writes a ghost file. Only the ghost extension is accepted, so this cannot
/// be used to overwrite any other kind of file.
fn write_ghost_file(path: &Path, file: &GhostFile) -> Result<(), String> {
    let extension_ok = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(FILE_EXTENSION));
    if !extension_ok {
        return Err("GhostFileName".into());
    }
    let json =
        serde_json::to_vec(&clean_file(file)?).map_err(|e| format!("GhostFileWrite: {e}"))?;
    write_atomic(path, &json, false).map_err(|e| format!("GhostFileWrite: {e}"))
}

fn ghosts_dir() -> Result<PathBuf, String> {
    Ok(get_data_dir()?.join("ghosts"))
}

pub(super) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("GhostTask: {e}"))?
}

/// Names the film at `path` and returns the traces kept for it.
///
/// Errors are codes: `GhostSourceUnavailable` when the source is not a local file.
#[tauri::command]
pub async fn ghost_open(path: String) -> Result<GhostFilm, String> {
    blocking(move || {
        let film_id = film_id(Path::new(&path))?;
        let store = load_store(&ghosts_dir()?, &film_id)?;
        Ok(GhostFilm {
            film_id,
            own: store.own,
            guests: store.guests,
        })
    })
    .await
}

/// Stores one of the viewer's own viewings, replacing an earlier state of the same viewing.
#[tauri::command]
pub async fn ghost_save_session(film_id: String, session: GhostSession) -> Result<(), String> {
    blocking(move || upsert_session(&ghosts_dir()?, &film_id, &session)).await
}

/// Adds a guest's trace to a film. `GhostTooMany` when the film already has the most it can hold.
#[tauri::command]
pub async fn ghost_add_guest(film_id: String, guest: GhostGuest) -> Result<(), String> {
    blocking(move || add_guest(&ghosts_dir()?, &film_id, &guest)).await
}

/// Removes a guest by id, or the viewer's own traces of the film when `ghost_id` is "own".
#[tauri::command]
pub async fn ghost_remove(film_id: String, ghost_id: String) -> Result<(), String> {
    blocking(move || remove_ghost(&ghosts_dir()?, &film_id, &ghost_id)).await
}

/// Reads a ghost file the user picked. `GhostFileInvalid` when it is not one.
#[tauri::command]
pub async fn ghost_read_file(path: String) -> Result<GhostFile, String> {
    blocking(move || read_ghost_file(Path::new(&path))).await
}

/// Writes a ghost file to the place the user picked.
#[tauri::command]
pub async fn ghost_write_file(path: String, file: GhostFile) -> Result<(), String> {
    blocking(move || write_ghost_file(Path::new(&path), &file)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("aura-ghosts-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn session(id: &str, started: f64) -> GhostSession {
        GhostSession {
            id: id.into(),
            started,
            duration: 6000.0,
            end: 3000.0,
            played: 2900.0,
            events: vec![GhostEvent {
                k: "p".into(),
                t: 100.0,
                d: Some(45.0),
                to: None,
            }],
        }
    }

    const FILM: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn film_id_follows_the_content_not_the_name() {
        let dir = temp_dir("id");
        let body: Vec<u8> = (0..300_000u32).map(|i| (i % 251) as u8).collect();
        std::fs::write(dir.join("a.mkv"), &body).unwrap();
        std::fs::write(dir.join("renamed.mkv"), &body).unwrap();
        let mut other = body.clone();
        *other.last_mut().unwrap() ^= 1;
        std::fs::write(dir.join("other.mkv"), &other).unwrap();
        std::fs::write(dir.join("small.mkv"), b"tiny").unwrap();
        std::fs::write(dir.join("empty.mkv"), b"").unwrap();

        let id = film_id(&dir.join("a.mkv")).unwrap();
        assert!(is_film_id(&id));
        assert_eq!(id, film_id(&dir.join("renamed.mkv")).unwrap());
        assert_ne!(id, film_id(&dir.join("other.mkv")).unwrap());
        assert!(is_film_id(&film_id(&dir.join("small.mkv")).unwrap()));
        assert_eq!(
            film_id(&dir.join("empty.mkv")).unwrap_err(),
            "GhostSourceUnavailable"
        );
        assert_eq!(
            film_id(&dir.join("missing.mkv")).unwrap_err(),
            "GhostSourceUnavailable"
        );
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn events_outside_the_rules_are_dropped() {
        let event = |k: &str, t: f64, d: Option<f64>, to: Option<f64>| GhostEvent {
            k: k.into(),
            t,
            d,
            to,
        };
        assert!(clean_event(&event("p", 10.0, Some(5.0), None)).is_some());
        assert!(clean_event(&event("r", 10.0, None, Some(4.0))).is_some());
        assert!(clean_event(&event("s", 10.0, None, Some(40.0))).is_some());
        // A pause carries no target, even when the input has one.
        assert_eq!(
            clean_event(&event("p", 10.0, Some(5.0), Some(1.0)))
                .unwrap()
                .to,
            None
        );
        assert_eq!(
            clean_event(&event("p", 10.0, Some(1e12), None)).unwrap().d,
            Some(MAX_PAUSE_SEC)
        );
        assert!(clean_event(&event("p", 10.0, None, None)).is_none());
        assert!(clean_event(&event("p", f64::NAN, Some(5.0), None)).is_none());
        assert!(clean_event(&event("p", -1.0, Some(5.0), None)).is_none());
        assert!(clean_event(&event("r", 10.0, None, Some(40.0))).is_none());
        assert!(clean_event(&event("s", 10.0, None, Some(4.0))).is_none());
        assert!(clean_event(&event("x", 10.0, None, None)).is_none());
    }

    #[test]
    fn names_and_ids_are_brought_inside_their_limits() {
        assert_eq!(clean_name("  Mira\n\u{7}  "), "Mira");
        assert_eq!(clean_name(&"я".repeat(90)).chars().count(), MAX_NAME_CHARS);
        assert!(clean_id("abc-DEF_123").is_some());
        assert!(clean_id("").is_none());
        assert!(clean_id("../x").is_none());
        assert!(clean_id(&"a".repeat(41)).is_none());
        assert!(!is_film_id("0123456789ABCDEF0123456789abcdef"));
        assert!(!is_film_id("../../../../windows/system32/abc"));
        assert_eq!(store_path(Path::new("x"), "..").unwrap_err(), "GhostFilmId");
    }

    #[test]
    fn a_viewing_is_stored_updated_and_capped() {
        let dir = temp_dir("store");
        upsert_session(&dir, FILM, &session("one", 1000.0)).unwrap();
        let mut later = session("one", 1000.0);
        later.end = 4000.0;
        upsert_session(&dir, FILM, &later).unwrap();
        let store = load_store(&dir, FILM).unwrap();
        assert_eq!(store.own.len(), 1);
        assert_eq!(store.own[0].end, 4000.0);

        for index in 0..MAX_SESSIONS + 5 {
            upsert_session(
                &dir,
                FILM,
                &session(&format!("s{index}"), 2000.0 + index as f64),
            )
            .unwrap();
        }
        let store = load_store(&dir, FILM).unwrap();
        assert_eq!(store.own.len(), MAX_SESSIONS);
        // The oldest viewings left first.
        assert!(store
            .own
            .iter()
            .all(|kept| kept.id != "one" && kept.id != "s0"));
        assert_eq!(
            store.own.last().unwrap().id,
            format!("s{}", MAX_SESSIONS + 4)
        );

        let mut broken = session("bad", 1.0);
        broken.duration = f64::INFINITY;
        assert_eq!(
            upsert_session(&dir, FILM, &broken).unwrap_err(),
            "GhostSessionInvalid"
        );
        assert_eq!(
            upsert_session(&dir, "nope", &session("x", 1.0)).unwrap_err(),
            "GhostFilmId"
        );
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn guests_are_added_replaced_limited_and_removed() {
        let dir = temp_dir("guests");
        let guest = |id: &str| GhostGuest {
            id: id.into(),
            name: "Mira".into(),
            added: 5.0,
            offset: 7.0,
            exact: false,
            sessions: vec![session("g", 10.0)],
        };
        add_guest(&dir, FILM, &guest("a")).unwrap();
        add_guest(&dir, FILM, &guest("a")).unwrap();
        assert_eq!(load_store(&dir, FILM).unwrap().guests.len(), 1);
        for index in 1..MAX_GUESTS {
            add_guest(&dir, FILM, &guest(&format!("g{index}"))).unwrap();
        }
        assert_eq!(
            add_guest(&dir, FILM, &guest("extra")).unwrap_err(),
            "GhostTooMany"
        );

        let mut empty = guest("empty");
        empty.sessions.clear();
        assert_eq!(
            add_guest(&dir, FILM, &empty).unwrap_err(),
            "GhostGuestInvalid"
        );
        let mut far = guest("far");
        far.offset = 1e9;
        assert_eq!(
            add_guest(&dir, FILM, &far).unwrap_err(),
            "GhostGuestInvalid"
        );

        upsert_session(&dir, FILM, &session("mine", 1.0)).unwrap();
        remove_ghost(&dir, FILM, "a").unwrap();
        remove_ghost(&dir, FILM, "own").unwrap();
        let store = load_store(&dir, FILM).unwrap();
        assert_eq!(store.guests.len(), MAX_GUESTS - 1);
        assert!(store.own.is_empty());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_emptied_store_leaves_no_file_and_a_broken_one_reads_as_empty() {
        let dir = temp_dir("empty");
        upsert_session(&dir, FILM, &session("one", 1.0)).unwrap();
        let path = store_path(&dir, FILM).unwrap();
        assert!(path.exists());
        remove_ghost(&dir, FILM, "own").unwrap();
        assert!(!path.exists());

        std::fs::write(&path, b"{ not json").unwrap();
        assert!(load_store(&dir, FILM).unwrap().own.is_empty());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_ghost_file_round_trips_and_strangers_are_refused() {
        let dir = temp_dir("file");
        let file = GhostFile {
            format: FILE_FORMAT.into(),
            version: FILE_VERSION,
            name: "  Mira  ".into(),
            made: 123.0,
            film: GhostFilmRef {
                id: FILM.into(),
                duration: 6000.0,
            },
            envelope: Some("QUJD".into()),
            sessions: vec![session("one", 10.0)],
        };
        let path = dir.join("film.aura-ghost");
        write_ghost_file(&path, &file).unwrap();
        let read = read_ghost_file(&path).unwrap();
        assert_eq!(read.name, "Mira");
        assert_eq!(read.film.id, FILM);
        assert_eq!(read.envelope.as_deref(), Some("QUJD"));
        assert_eq!(read.sessions, file.sessions);

        assert_eq!(
            write_ghost_file(&dir.join("film.json"), &file).unwrap_err(),
            "GhostFileName"
        );
        assert_eq!(
            write_ghost_file(&dir.join("settings"), &file).unwrap_err(),
            "GhostFileName"
        );

        let mut empty = file.clone();
        empty.sessions.clear();
        assert_eq!(
            write_ghost_file(&path, &empty).unwrap_err(),
            "GhostFileEmpty"
        );

        std::fs::write(
            dir.join("other.aura-ghost"),
            br#"{"format":"something","version":1}"#,
        )
        .unwrap();
        assert_eq!(
            read_ghost_file(&dir.join("other.aura-ghost")).unwrap_err(),
            "GhostFileInvalid"
        );
        std::fs::write(dir.join("text.aura-ghost"), b"hello").unwrap();
        assert_eq!(
            read_ghost_file(&dir.join("text.aura-ghost")).unwrap_err(),
            "GhostFileInvalid"
        );
        std::fs::write(
            dir.join("big.aura-ghost"),
            vec![b' '; MAX_FILE_BYTES as usize + 1],
        )
        .unwrap();
        assert_eq!(
            read_ghost_file(&dir.join("big.aura-ghost")).unwrap_err(),
            "GhostFileInvalid"
        );
        assert_eq!(
            read_ghost_file(&dir.join("missing.aura-ghost")).unwrap_err(),
            "GhostFileUnreadable"
        );

        // A bad envelope or film id is dropped, the trace itself is kept.
        let mut odd = file.clone();
        odd.envelope = Some("<script>".into());
        odd.film.id = "../x".into();
        let cleaned = clean_file(&odd).unwrap();
        assert_eq!(cleaned.envelope, None);
        assert_eq!(cleaned.film.id, "");
        let _ = std::fs::remove_dir_all(dir);
    }
}
