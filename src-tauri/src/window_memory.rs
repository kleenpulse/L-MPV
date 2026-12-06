//! Aura's window size memory.
//!
//! By default the player keeps the size and place the user gives its window:
//! a new file never resizes it, and resizing by hand is free in any shape. A
//! film whose shape does not match is letterboxed by mpv (`keepaspect`), in
//! black unless Ambient fills the bars. The window comes back at that size
//! and place on the next launch.
//!
//! The other mode, `fit`, is upstream's: each video sizes the window to
//! itself and dragging an edge keeps the film's shape.
//!
//! Kept in `config/window.json`. The frontend reports the window's place as
//! the user moves it (it knows when Float or full screen is up, which must
//! not be remembered); this module restores it before the window is shown.

use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::commands::types::get_config_dir;
use crate::logging;
use crate::window_aspect_ratio::{MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH};

const FILE: &str = "window.json";

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum WindowSizeMode {
    /// Keep the user's size and place; letterbox films that do not match.
    #[default]
    Remember,
    /// Size the window to each video and keep its shape while resizing.
    Fit,
}

/// The window's outer top-left corner and inner size, in physical pixels.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub struct WindowRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct WindowMemory {
    pub mode: WindowSizeMode,
    /// The last place and size the user left the window at (not maximized).
    pub rect: Option<WindowRect>,
    pub maximized: bool,
}

/// Whether windows follow the video (`fit`). Read on every resize drag.
static FITS_VIDEO: AtomicBool = AtomicBool::new(false);

/// True when the window should size itself to each video and keep its shape.
pub fn fits_video() -> bool {
    FITS_VIDEO.load(Ordering::Relaxed)
}

fn load() -> WindowMemory {
    get_config_dir()
        .ok()
        .and_then(|dir| std::fs::read_to_string(dir.join(FILE)).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn store(memory: &WindowMemory) -> Result<(), String> {
    let dir = get_config_dir()?;
    let text = serde_json::to_string_pretty(memory).map_err(|e| e.to_string())?;
    let path = dir.join(FILE);
    let temp = dir.join(format!("{FILE}.tmp"));
    std::fs::write(&temp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, &path).map_err(|e| e.to_string())
}

/// A monitor's usable area as (left, top, right, bottom).
type Area = (i64, i64, i64, i64);

fn area_of(monitor: &Monitor) -> Area {
    let work = monitor.work_area();
    let (x, y) = (work.position.x as i64, work.position.y as i64);
    (x, y, x + work.size.width as i64, y + work.size.height as i64)
}

/// The rect to restore, or None if it no longer fits a screen: too small, or
/// not showing at least a grabbable piece (title bar width 120, height 48)
/// on any monitor, as after a monitor is unplugged.
pub fn usable_rect(rect: WindowRect, areas: &[Area], scale: f64) -> Option<WindowRect> {
    let min_w = (MIN_WINDOW_WIDTH * scale).round() as u32;
    let min_h = (MIN_WINDOW_HEIGHT * scale).round() as u32;
    if rect.width < min_w || rect.height < min_h {
        return None;
    }
    let (left, top) = (rect.x as i64, rect.y as i64);
    let (right, bottom) = (left + rect.width as i64, top + rect.height as i64);
    let visible = areas.iter().any(|&(a_left, a_top, a_right, a_bottom)| {
        let w = right.min(a_right) - left.max(a_left);
        // The top strip, where the title bar is, must be on the screen.
        let top_on = top >= a_top && top < a_bottom - 48;
        w >= 120 && top_on && bottom > a_top
    });
    visible.then_some(rect)
}

/// Loads the memory and puts the window back where the user left it. Call
/// once in setup, before the window is shown.
pub fn restore(window: &WebviewWindow) {
    let memory = load();
    FITS_VIDEO.store(memory.mode == WindowSizeMode::Fit, Ordering::Relaxed);
    if memory.mode != WindowSizeMode::Remember {
        return;
    }
    let Some(rect) = memory.rect else { return };
    let areas: Vec<Area> = window
        .available_monitors()
        .map(|monitors| monitors.iter().map(area_of).collect())
        .unwrap_or_default();
    let scale = window.scale_factor().unwrap_or(1.0);
    let Some(rect) = usable_rect(rect, &areas, scale) else {
        logging::log_warn("window-memory", "the remembered window no longer fits a screen; using the default");
        return;
    };
    let _ = window.set_size(PhysicalSize::new(rect.width, rect.height));
    let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
    if memory.maximized {
        let _ = window.maximize();
    }
}

#[tauri::command]
pub fn get_window_memory() -> WindowMemory {
    load()
}

#[tauri::command]
pub fn set_window_size_mode(mode: WindowSizeMode) -> Result<(), String> {
    let mut memory = load();
    memory.mode = mode;
    FITS_VIDEO.store(mode == WindowSizeMode::Fit, Ordering::Relaxed);
    store(&memory)
}

/// Remembers where the user left the window. `rect` is None while it is
/// maximized: the last normal rect is kept for when it is restored.
#[tauri::command]
pub fn remember_window_rect(rect: Option<WindowRect>, maximized: bool) -> Result<(), String> {
    let mut memory = load();
    if let Some(rect) = rect {
        memory.rect = Some(rect);
    }
    memory.maximized = maximized;
    store(&memory)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Area = (0, 0, 1920, 1040);

    fn rect(x: i32, y: i32, width: u32, height: u32) -> WindowRect {
        WindowRect { x, y, width, height }
    }

    #[test]
    fn keeps_a_window_on_the_screen() {
        let r = rect(100, 100, 1000, 600);
        assert_eq!(usable_rect(r, &[SCREEN], 1.0), Some(r));
    }

    #[test]
    fn drops_a_window_left_on_a_monitor_that_is_gone() {
        assert_eq!(usable_rect(rect(2500, 100, 1000, 600), &[SCREEN], 1.0), None);
        assert_eq!(usable_rect(rect(100, 100, 1000, 600), &[], 1.0), None);
    }

    #[test]
    fn drops_a_window_whose_title_bar_is_off_the_screen() {
        assert_eq!(usable_rect(rect(100, -300, 1000, 600), &[SCREEN], 1.0), None);
        assert_eq!(usable_rect(rect(100, 1020, 1000, 600), &[SCREEN], 1.0), None);
    }

    #[test]
    fn keeps_a_window_mostly_off_to_the_side() {
        let r = rect(-850, 100, 1000, 600);
        assert_eq!(usable_rect(r, &[SCREEN], 1.0), Some(r));
    }

    #[test]
    fn drops_a_window_smaller_than_the_minimum() {
        assert_eq!(usable_rect(rect(100, 100, 400, 600), &[SCREEN], 1.0), None);
        assert_eq!(usable_rect(rect(100, 100, 600, 300), &[SCREEN], 2.0), None);
    }

    #[test]
    fn defaults_to_remember_and_reads_old_files() {
        assert_eq!(WindowMemory::default().mode, WindowSizeMode::Remember);
        let memory: WindowMemory = serde_json::from_str(r#"{"mode":"fit"}"#).unwrap();
        assert_eq!(memory.mode, WindowSizeMode::Fit);
        assert_eq!(memory.rect, None);
    }
}
