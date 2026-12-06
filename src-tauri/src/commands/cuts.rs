//! Cut files: instructions for playing a film differently, kept per film.
//!
//! A cut lists the parts of a film to play, in order, and notes to show at
//! given moments. It never holds any of the film. The frontend plays and
//! edits cuts; this module keeps them in `data/cuts/<film>.json` and reads and
//! writes the small files viewers pass to each other. A film is named the way
//! Ghosts names it, so both features agree on what "the same film" is.
//!
//! Everything that comes from the frontend or from a cut file is treated as
//! untrusted: it is parsed into fixed shapes and every number, text and list
//! is brought inside its limits before it is stored or handed on.

use super::ghosts::{
    blocking, clean_envelope, clean_id, clean_text, film_id, finite_in, is_film_id, GhostFilmRef,
    MAX_FILM_SEC,
};
use super::types::{get_data_dir, write_atomic};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const FILE_FORMAT: &str = "aura-cut";
const FILE_VERSION: u32 = 1;
const FILE_EXTENSION: &str = "aura-cut";
const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_PARTS: usize = 500;
const MAX_NOTES: usize = 300;
const MAX_CUTS: usize = 12;
const MAX_TITLE_CHARS: usize = 60;
const MAX_AUTHOR_CHARS: usize = 40;
const MAX_NOTE_CHARS: usize = 280;
/// Shorter parts are leftovers of an edit, not something to play.
const MIN_PART_SEC: f64 = 0.2;
const MIN_NOTE_SEC: f64 = 2.0;
const MAX_NOTE_SEC: f64 = 20.0;

/// Serializes every change to the cut stores.
static STORE_LOCK: Mutex<()> = Mutex::new(());

/// A stretch of the film to play.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CutPart {
    pub from: f64,
    pub to: f64,
}

/// A line of commentary shown when playback reaches `at`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CutNote {
    pub at: f64,
    pub text: String,
    /// Seconds the line stays on screen.
    #[serde(rename = "for", default, skip_serializing_if = "Option::is_none")]
    pub show_for: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cut {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub made: f64,
    /// Played in this order; a later part may lie earlier in the film.
    #[serde(default)]
    pub parts: Vec<CutPart>,
    #[serde(default)]
    pub notes: Vec<CutNote>,
}

/// The file one viewer hands to another.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CutFile {
    pub format: String,
    pub version: u32,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub made: f64,
    #[serde(default)]
    pub film: GhostFilmRef,
    /// Loudness of the film at one value per second, base64; lines up another copy of the film.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub envelope: Option<String>,
    #[serde(default)]
    pub parts: Vec<CutPart>,
    #[serde(default)]
    pub notes: Vec<CutNote>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct CutStore {
    #[serde(default)]
    cuts: Vec<Cut>,
    /// The cut the film plays with; none means the whole film.
    #[serde(default)]
    active: Option<String>,
}

/// The cuts kept for the film that is open.
#[derive(Debug, Serialize)]
pub struct CutFilm {
    pub film_id: String,
    pub cuts: Vec<Cut>,
    pub active: Option<String>,
}

fn clean_parts(parts: &[CutPart]) -> Vec<CutPart> {
    parts
        .iter()
        .filter_map(|part| {
            let from = finite_in(part.from, 0.0, MAX_FILM_SEC)?;
            let to = finite_in(part.to, 0.0, MAX_FILM_SEC)?;
            (to - from >= MIN_PART_SEC).then_some(CutPart { from, to })
        })
        .take(MAX_PARTS)
        .collect()
}

/// Cleans notes and puts them in time order.
fn clean_notes(notes: &[CutNote]) -> Vec<CutNote> {
    let mut clean: Vec<CutNote> = notes
        .iter()
        .filter_map(|note| {
            let text = clean_text(&note.text, MAX_NOTE_CHARS);
            if text.is_empty() {
                return None;
            }
            Some(CutNote {
                at: finite_in(note.at, 0.0, MAX_FILM_SEC)?,
                text,
                show_for: note
                    .show_for
                    .filter(|seconds| seconds.is_finite())
                    .map(|seconds| seconds.clamp(MIN_NOTE_SEC, MAX_NOTE_SEC)),
            })
        })
        .take(MAX_NOTES)
        .collect();
    clean.sort_by(|a, b| a.at.total_cmp(&b.at));
    clean
}

/// A cut with nothing to play is no cut.
fn clean_cut(cut: &Cut) -> Option<Cut> {
    let parts = clean_parts(&cut.parts);
    if parts.is_empty() {
        return None;
    }
    Some(Cut {
        id: clean_id(&cut.id)?,
        title: clean_text(&cut.title, MAX_TITLE_CHARS),
        author: clean_text(&cut.author, MAX_AUTHOR_CHARS),
        made: finite_in(cut.made, 0.0, 1e14).unwrap_or(0.0),
        parts,
        notes: clean_notes(&cut.notes),
    })
}

fn clean_file(file: &CutFile) -> Result<CutFile, String> {
    if file.format != FILE_FORMAT || file.version != FILE_VERSION {
        return Err("CutFileInvalid".into());
    }
    let parts = clean_parts(&file.parts);
    if parts.is_empty() {
        return Err("CutFileEmpty".into());
    }
    Ok(CutFile {
        format: FILE_FORMAT.into(),
        version: FILE_VERSION,
        title: clean_text(&file.title, MAX_TITLE_CHARS),
        author: clean_text(&file.author, MAX_AUTHOR_CHARS),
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
        parts,
        notes: clean_notes(&file.notes),
    })
}

fn store_path(dir: &Path, film: &str) -> Result<PathBuf, String> {
    if !is_film_id(film) {
        return Err("CutFilmId".into());
    }
    Ok(dir.join(format!("{film}.json")))
}

/// Reads a film's cuts. A missing or unreadable file is an empty store.
fn load_store(dir: &Path, film: &str) -> Result<CutStore, String> {
    let path = store_path(dir, film)?;
    let store = std::fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<CutStore>(&content).ok())
        .unwrap_or_default();
    let mut cuts: Vec<Cut> = Vec::new();
    for cut in store.cuts.iter().filter_map(clean_cut) {
        if cuts.len() < MAX_CUTS && !cuts.iter().any(|kept| kept.id == cut.id) {
            cuts.push(cut);
        }
    }
    let active = store
        .active
        .filter(|id| cuts.iter().any(|cut| &cut.id == id));
    Ok(CutStore { cuts, active })
}

fn save_store(dir: &Path, film: &str, store: &CutStore) -> Result<(), String> {
    let path = store_path(dir, film)?;
    if store.cuts.is_empty() {
        let _ = std::fs::remove_file(path);
        return Ok(());
    }
    let json = serde_json::to_vec(store).map_err(|e| format!("CutStore: {e}"))?;
    write_atomic(&path, &json, false).map_err(|e| format!("CutStore: {e}"))
}

fn change_store(
    dir: &Path,
    film: &str,
    change: impl FnOnce(&mut CutStore) -> Result<(), String>,
) -> Result<(), String> {
    let _guard = STORE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut store = load_store(dir, film)?;
    change(&mut store)?;
    save_store(dir, film, &store)
}

/// Stores a cut, replacing an earlier state of the same cut in place.
fn upsert_cut(dir: &Path, film: &str, cut: &Cut) -> Result<(), String> {
    let cut = clean_cut(cut).ok_or("CutInvalid")?;
    change_store(dir, film, |store| {
        if let Some(kept) = store.cuts.iter_mut().find(|kept| kept.id == cut.id) {
            *kept = cut;
            return Ok(());
        }
        if store.cuts.len() >= MAX_CUTS {
            return Err("CutTooMany".into());
        }
        store.cuts.push(cut);
        Ok(())
    })
}

fn remove_cut(dir: &Path, film: &str, cut: &str) -> Result<(), String> {
    change_store(dir, film, |store| {
        store.cuts.retain(|kept| kept.id != cut);
        if store.active.as_deref() == Some(cut) {
            store.active = None;
        }
        Ok(())
    })
}

/// Chooses the cut the film plays with; `None` goes back to the whole film.
fn set_active(dir: &Path, film: &str, cut: Option<&str>) -> Result<(), String> {
    change_store(dir, film, |store| {
        match cut {
            Some(id) if store.cuts.iter().any(|kept| kept.id == id) => {
                store.active = Some(id.to_string());
            }
            Some(_) => return Err("CutUnknown".into()),
            None => store.active = None,
        }
        Ok(())
    })
}

fn read_cut_file(path: &Path) -> Result<CutFile, String> {
    let metadata = std::fs::metadata(path).map_err(|_| "CutFileUnreadable")?;
    if !metadata.is_file() {
        return Err("CutFileUnreadable".into());
    }
    if metadata.len() > MAX_FILE_BYTES {
        return Err("CutFileInvalid".into());
    }
    let content = std::fs::read_to_string(path).map_err(|_| "CutFileInvalid")?;
    let file = serde_json::from_str::<CutFile>(&content).map_err(|_| "CutFileInvalid")?;
    clean_file(&file)
}

/// Writes a cut file. Only the cut extension is accepted, so this cannot be
/// used to overwrite any other kind of file.
fn write_cut_file(path: &Path, file: &CutFile) -> Result<(), String> {
    let extension_ok = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(FILE_EXTENSION));
    if !extension_ok {
        return Err("CutFileName".into());
    }
    // Pretty-printed: a cut file is meant to be read and edited by hand too.
    let json = serde_json::to_vec_pretty(&clean_file(file)?)
        .map_err(|e| format!("CutFileWrite: {e}"))?;
    write_atomic(path, &json, false).map_err(|e| format!("CutFileWrite: {e}"))
}

fn cuts_dir() -> Result<PathBuf, String> {
    Ok(get_data_dir()?.join("cuts"))
}

/// Names the film at `path` and returns the cuts kept for it.
///
/// Errors are codes: `GhostSourceUnavailable` when the source is not a local file.
#[tauri::command]
pub async fn cut_open(path: String) -> Result<CutFilm, String> {
    blocking(move || {
        let film_id = film_id(Path::new(&path))?;
        let store = load_store(&cuts_dir()?, &film_id)?;
        Ok(CutFilm {
            film_id,
            cuts: store.cuts,
            active: store.active,
        })
    })
    .await
}

/// Stores a new cut or the new state of an edited one. `CutTooMany` when the film holds the most it can.
#[tauri::command]
pub async fn cut_save(film_id: String, cut: Cut) -> Result<(), String> {
    blocking(move || upsert_cut(&cuts_dir()?, &film_id, &cut)).await
}

#[tauri::command]
pub async fn cut_remove(film_id: String, cut_id: String) -> Result<(), String> {
    blocking(move || remove_cut(&cuts_dir()?, &film_id, &cut_id)).await
}

/// Chooses the cut a film plays with; no id means the whole film.
#[tauri::command]
pub async fn cut_set_active(film_id: String, cut_id: Option<String>) -> Result<(), String> {
    blocking(move || set_active(&cuts_dir()?, &film_id, cut_id.as_deref())).await
}

/// Reads a cut file the user picked. `CutFileInvalid` when it is not one.
#[tauri::command]
pub async fn cut_read_file(path: String) -> Result<CutFile, String> {
    blocking(move || read_cut_file(Path::new(&path))).await
}

/// Writes a cut file to the place the user picked.
#[tauri::command]
pub async fn cut_write_file(path: String, file: CutFile) -> Result<(), String> {
    blocking(move || write_cut_file(Path::new(&path), &file)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("aura-cuts-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn part(from: f64, to: f64) -> CutPart {
        CutPart { from, to }
    }

    fn note(at: f64, text: &str) -> CutNote {
        CutNote {
            at,
            text: text.into(),
            show_for: None,
        }
    }

    fn cut(id: &str) -> Cut {
        Cut {
            id: id.into(),
            title: "No songs".into(),
            author: "Mira".into(),
            made: 5.0,
            parts: vec![part(0.0, 100.0), part(160.0, 600.0)],
            notes: vec![note(300.0, "later"), note(20.0, "sooner")],
        }
    }

    const FILM: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn parts_and_notes_are_brought_inside_their_limits() {
        let parts = clean_parts(&[
            part(0.0, 100.0),
            part(50.0, 50.1),
            part(200.0, 100.0),
            part(f64::NAN, 10.0),
            part(-5.0, 10.0),
            part(10.0, f64::INFINITY),
            part(300.0, 200.0 + MAX_FILM_SEC),
        ]);
        assert_eq!(parts, vec![part(0.0, 100.0)]);
        // The listed order is the playing order and is kept.
        assert_eq!(
            clean_parts(&[part(300.0, 400.0), part(0.0, 100.0)]),
            vec![part(300.0, 400.0), part(0.0, 100.0)]
        );

        let notes = clean_notes(&[
            note(300.0, "later"),
            note(20.0, "  sooner\n"),
            note(10.0, "   "),
            note(f64::NAN, "lost"),
            CutNote {
                at: 40.0,
                text: "long".into(),
                show_for: Some(900.0),
            },
        ]);
        assert_eq!(
            notes.iter().map(|n| n.text.as_str()).collect::<Vec<_>>(),
            vec!["sooner", "long", "later"]
        );
        assert_eq!(notes[1].show_for, Some(MAX_NOTE_SEC));
        assert_eq!(
            clean_notes(&[note(1.0, &"я".repeat(900))])[0].text.chars().count(),
            MAX_NOTE_CHARS
        );
    }

    #[test]
    fn a_cut_with_nothing_to_play_is_refused() {
        let mut empty = cut("a");
        empty.parts = vec![part(5.0, 5.05)];
        assert!(clean_cut(&empty).is_none());
        let mut odd = cut("../x");
        assert!(clean_cut(&odd).is_none());
        odd.id = "fine".into();
        odd.title = "x".repeat(200);
        assert_eq!(clean_cut(&odd).unwrap().title.len(), MAX_TITLE_CHARS);
    }

    #[test]
    fn cuts_are_stored_edited_in_place_limited_and_removed() {
        let dir = temp_dir("store");
        upsert_cut(&dir, FILM, &cut("a")).unwrap();
        upsert_cut(&dir, FILM, &cut("b")).unwrap();
        let mut edited = cut("a");
        edited.title = "Edited".into();
        upsert_cut(&dir, FILM, &edited).unwrap();
        let store = load_store(&dir, FILM).unwrap();
        // An edit keeps the cut's place in the list.
        assert_eq!(
            store.cuts.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(),
            vec!["Edited", "No songs"]
        );
        assert_eq!(store.cuts[0].notes[0].text, "sooner");

        for index in 2..MAX_CUTS {
            upsert_cut(&dir, FILM, &cut(&format!("c{index}"))).unwrap();
        }
        assert_eq!(upsert_cut(&dir, FILM, &cut("extra")).unwrap_err(), "CutTooMany");
        // A full store can still take edits.
        upsert_cut(&dir, FILM, &edited).unwrap();

        set_active(&dir, FILM, Some("b")).unwrap();
        assert_eq!(load_store(&dir, FILM).unwrap().active.as_deref(), Some("b"));
        assert_eq!(set_active(&dir, FILM, Some("nope")).unwrap_err(), "CutUnknown");
        remove_cut(&dir, FILM, "b").unwrap();
        let store = load_store(&dir, FILM).unwrap();
        assert_eq!(store.active, None);
        assert_eq!(store.cuts.len(), MAX_CUTS - 1);

        set_active(&dir, FILM, Some("a")).unwrap();
        set_active(&dir, FILM, None).unwrap();
        assert_eq!(load_store(&dir, FILM).unwrap().active, None);
        assert_eq!(upsert_cut(&dir, "nope", &cut("x")).unwrap_err(), "CutFilmId");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_emptied_store_leaves_no_file_and_a_broken_one_reads_as_empty() {
        let dir = temp_dir("empty");
        upsert_cut(&dir, FILM, &cut("a")).unwrap();
        let path = store_path(&dir, FILM).unwrap();
        assert!(path.exists());
        remove_cut(&dir, FILM, "a").unwrap();
        assert!(!path.exists());
        std::fs::write(&path, b"{ not json").unwrap();
        assert!(load_store(&dir, FILM).unwrap().cuts.is_empty());
        // An active id that points at nothing is dropped on reading.
        std::fs::write(&path, br#"{"cuts":[],"active":"gone"}"#).unwrap();
        assert_eq!(load_store(&dir, FILM).unwrap().active, None);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_cut_file_round_trips_and_strangers_are_refused() {
        let dir = temp_dir("file");
        let file = CutFile {
            format: FILE_FORMAT.into(),
            version: FILE_VERSION,
            title: "  No songs  ".into(),
            author: "Mira".into(),
            made: 123.0,
            film: GhostFilmRef {
                id: FILM.into(),
                duration: 600.0,
            },
            envelope: Some("QUJD".into()),
            parts: vec![part(300.0, 600.0), part(0.0, 250.0)],
            notes: vec![CutNote {
                at: 10.0,
                text: "Watch the left corner".into(),
                show_for: Some(6.0),
            }],
        };
        let path = dir.join("film.aura-cut");
        write_cut_file(&path, &file).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        // The note's length is written under the name people will type by hand.
        assert!(text.contains("\"for\": 6.0"));
        let read = read_cut_file(&path).unwrap();
        assert_eq!(read.title, "No songs");
        assert_eq!(read.parts, file.parts);
        assert_eq!(read.notes, file.notes);
        assert_eq!(read.envelope.as_deref(), Some("QUJD"));

        // A file written by hand needs only the format, the version and the parts.
        std::fs::write(
            dir.join("hand.aura-cut"),
            br#"{"format":"aura-cut","version":1,"parts":[{"from":0,"to":90}],"notes":[{"at":5,"text":"hi"}]}"#,
        )
        .unwrap();
        let hand = read_cut_file(&dir.join("hand.aura-cut")).unwrap();
        assert_eq!(hand.parts, vec![part(0.0, 90.0)]);
        assert_eq!(hand.film.id, "");

        assert_eq!(write_cut_file(&dir.join("film.json"), &file).unwrap_err(), "CutFileName");
        let mut empty = file.clone();
        empty.parts.clear();
        assert_eq!(write_cut_file(&path, &empty).unwrap_err(), "CutFileEmpty");
        std::fs::write(dir.join("ghost.aura-cut"), br#"{"format":"aura-ghost","version":1}"#).unwrap();
        assert_eq!(read_cut_file(&dir.join("ghost.aura-cut")).unwrap_err(), "CutFileInvalid");
        std::fs::write(dir.join("big.aura-cut"), vec![b' '; MAX_FILE_BYTES as usize + 1]).unwrap();
        assert_eq!(read_cut_file(&dir.join("big.aura-cut")).unwrap_err(), "CutFileInvalid");
        assert_eq!(read_cut_file(&dir.join("missing.aura-cut")).unwrap_err(), "CutFileUnreadable");
        let _ = std::fs::remove_dir_all(dir);
    }
}
