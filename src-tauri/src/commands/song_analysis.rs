//! Now Playing's reading of a song, made once and kept on disk.
//!
//! - The shape: how loud the song is from start to end, as `SHAPE_STEPS`
//!   values from 0 to 255. Drawn as the position line, so a long mix shows
//!   where it builds and drops.
//! - The map: the song's spectrum, `MAP_FPS` times a second for its whole
//!   length, `BANDS_COUNT` bands from 0 to 255 per frame. The visualizers read
//!   it at the playhead (and ahead of it), so they follow the file itself:
//!   on time, whatever the volume, and they can see a drop coming.
//!
//! The bands are the control bar visualizer's (same edges, same loudness
//! scale), so its styles look the same fed from the map.
//!
//! ffmpeg decodes the audio once (mono, `RATE` Hz) for both.

use std::fs;
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use super::types::{is_audio_extension, write_atomic};
use crate::audio_capture::{build_band_indices, BANDS_COUNT, FFT_SIZE};

pub const SHAPE_STEPS: usize = 600;
pub const MAP_FPS: usize = 50;
const ANALYSIS_VERSION: &[u8] = b"song-analysis-1";
const RATE: usize = 32_000;
/// Samples between two map frames.
const HOP: usize = RATE / MAP_FPS;
/// 50 ms of audio per loudness reading.
const WINDOW: usize = RATE / 20;
/// Quieter than this (dB below full scale) draws as nothing in the shape.
const FLOOR_DB: f32 = -48.0;
/// A decode running longer than this is given up.
const MAX_DECODE: Duration = Duration::from_secs(240);

/// Only the newest request decodes; an older one stops at its next read.
static LATEST: AtomicU64 = AtomicU64::new(0);

// ─── The shape ─────────────────────────────────────────

/// Loudness readings (RMS, 0..1) to `steps` values from 0 to 255. Each step is
/// the energy of its readings in decibels above `FLOOR_DB`, scaled so the
/// loudest step is 255.
pub fn shape_from_windows(windows: &[f32], steps: usize) -> Vec<u8> {
    if windows.is_empty() || steps == 0 {
        return vec![0; steps];
    }
    let levels: Vec<f32> = (0..steps)
        .map(|step| {
            let end = ((step + 1) * windows.len() / steps).clamp(1, windows.len());
            let start = (step * windows.len() / steps).min(end - 1);
            let part = &windows[start..end];
            let energy = part.iter().map(|value| value * value).sum::<f32>() / part.len() as f32;
            let db = 10.0 * energy.max(1e-12).log10();
            ((db - FLOOR_DB) / -FLOOR_DB).clamp(0.0, 1.0)
        })
        .collect();
    let loudest = levels.iter().copied().fold(0.0_f32, f32::max);
    if loudest <= 0.0 {
        return vec![0; steps];
    }
    levels.iter().map(|level| (level / loudest * 255.0).round() as u8).collect()
}

// ─── The map ───────────────────────────────────────────

/// A radix-2 FFT of `FFT_SIZE` points with a Hann window, tables made once.
struct Fft {
    reversed: Vec<usize>,
    window: Vec<f32>,
    twiddles: Vec<(f32, f32)>,
    real: Vec<f32>,
    imag: Vec<f32>,
}

impl Fft {
    fn new() -> Self {
        let bits = FFT_SIZE.trailing_zeros();
        let reversed = (0..FFT_SIZE).map(|index| index.reverse_bits() >> (usize::BITS - bits)).collect();
        let window = (0..FFT_SIZE)
            .map(|index| 0.5 * (1.0 - (2.0 * std::f32::consts::PI * index as f32 / (FFT_SIZE - 1) as f32).cos()))
            .collect();
        let mut twiddles = Vec::with_capacity(FFT_SIZE - 1);
        let mut half = 1;
        while half < FFT_SIZE {
            let step = -2.0 * std::f32::consts::PI / (half * 2) as f32;
            for index in 0..half {
                let (sin, cos) = (step * index as f32).sin_cos();
                twiddles.push((cos, sin));
            }
            half *= 2;
        }
        Self { reversed, window, twiddles, real: vec![0.0; FFT_SIZE], imag: vec![0.0; FFT_SIZE] }
    }

    /// Magnitudes of `samples` (oldest first), in `real` afterwards (first half).
    fn run(&mut self, samples: impl Iterator<Item = f32>) {
        for (index, sample) in samples.take(FFT_SIZE).enumerate() {
            let at = self.reversed[index];
            self.real[at] = sample * self.window[index];
            self.imag[at] = 0.0;
        }
        let mut half = 1;
        while half < FFT_SIZE {
            let offset = half - 1;
            for index in 0..half {
                let (cos, sin) = self.twiddles[offset + index];
                let mut group = 0;
                while group < FFT_SIZE {
                    let (a, b) = (group + index, group + index + half);
                    let re = self.real[b] * cos - self.imag[b] * sin;
                    let im = self.real[b] * sin + self.imag[b] * cos;
                    self.real[b] = self.real[a] - re;
                    self.imag[b] = self.imag[a] - im;
                    self.real[a] += re;
                    self.imag[a] += im;
                    group += half * 2;
                }
            }
            half *= 2;
        }
        for index in 0..FFT_SIZE / 2 {
            self.real[index] = (self.real[index] * self.real[index] + self.imag[index] * self.imag[index]).sqrt();
        }
    }
}

/// One band's level, 0..1, the way the control bar visualizer measures it:
/// mostly the band's peak, on a 46 dB scale tilted up toward the highs.
fn band_level(magnitudes: &[f32], band: usize) -> f32 {
    let mut peak = 0.0_f32;
    let mut energy = 0.0_f32;
    for &magnitude in magnitudes {
        peak = peak.max(magnitude);
        energy += magnitude * magnitude;
    }
    let rms = (energy / magnitudes.len().max(1) as f32).sqrt();
    let combined = (peak * 0.7 + rms * 0.3) * 4.0 / FFT_SIZE as f32;
    let db = 20.0 * combined.max(1e-5).log10() + band as f32 * 0.75;
    ((db + 46.0) / 46.0).clamp(0.0, 1.0)
}

/// Reads mono samples and keeps the shape's loudness readings and the map's
/// frames. Frame `k` is centred on sample `k * HOP`.
struct Reader {
    sum: f64,
    count: usize,
    windows: Vec<f32>,
    ring: Vec<f32>,
    written: usize,
    fft: Fft,
    edges: [usize; BANDS_COUNT + 1],
    map: Vec<u8>,
    carry: Option<u8>,
}

impl Reader {
    fn new() -> Self {
        Self {
            sum: 0.0,
            count: 0,
            windows: Vec::new(),
            ring: vec![0.0; FFT_SIZE],
            written: 0,
            fft: Fft::new(),
            edges: build_band_indices(RATE as u32),
            map: Vec::new(),
            carry: None,
        }
    }

    fn feed(&mut self, mut bytes: &[u8]) {
        if let Some(low) = self.carry.take() {
            let Some((&high, rest)) = bytes.split_first() else {
                self.carry = Some(low);
                return;
            };
            self.sample(f32::from(i16::from_le_bytes([low, high])) / 32768.0);
            bytes = rest;
        }
        let pairs = bytes.chunks_exact(2);
        self.carry = pairs.remainder().first().copied();
        for pair in pairs {
            self.sample(f32::from(i16::from_le_bytes([pair[0], pair[1]])) / 32768.0);
        }
    }

    fn sample(&mut self, value: f32) {
        self.sum += f64::from(value * value);
        self.count += 1;
        if self.count == WINDOW {
            self.windows.push((self.sum / WINDOW as f64).sqrt() as f32);
            self.sum = 0.0;
            self.count = 0;
        }
        self.push(value);
    }

    fn push(&mut self, value: f32) {
        self.ring[self.written % FFT_SIZE] = value;
        self.written += 1;
        // The window now ends half an FFT past a frame's sample: that frame is due.
        if self.written >= FFT_SIZE / 2 && (self.written - FFT_SIZE / 2) % HOP == 0 {
            self.frame();
        }
    }

    fn frame(&mut self) {
        let start = self.written;
        let ring = &self.ring;
        self.fft.run((0..FFT_SIZE).map(|index| ring[(start + index) % FFT_SIZE]));
        for band in 0..BANDS_COUNT {
            let (from, to) = (self.edges[band], self.edges[band + 1].max(self.edges[band] + 1));
            let level = band_level(&self.fft.real[from..to.min(FFT_SIZE / 2)], band);
            self.map.push((level * 255.0).round() as u8);
        }
    }

    /// Ends the song: the last loudness reading, and the frames up to its end.
    fn finish(mut self) -> (Vec<f32>, Vec<u8>) {
        if self.count > 0 {
            self.windows.push((self.sum / self.count as f64).sqrt() as f32);
        }
        let heard = self.written;
        let frames = heard.div_ceil(HOP);
        while self.map.len() < frames * BANDS_COUNT {
            self.push(0.0);
        }
        self.map.truncate(frames * BANDS_COUNT);
        (self.windows, self.map)
    }
}

// ─── Decoding and the cache ────────────────────────────

fn decode(path: &Path, ticket: u64) -> Result<(Vec<f32>, Vec<u8>), String> {
    let mut command = Command::new(super::heatmap::resolve_ffmpeg_path());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = command
        .args(["-nostdin", "-v", "error", "-i"])
        // `file:` keeps a path from ever being read as another ffmpeg protocol.
        .arg(format!("file:{}", path.display()))
        .args(["-map", "0:a:0", "-vn", "-ac", "1", "-ar", &RATE.to_string(), "-f", "s16le", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| error.to_string())?;
    let mut stdout = child.stdout.take().ok_or("ANALYSIS_NO_PIPE")?;
    let began = Instant::now();
    let mut reader = Reader::new();
    let mut buffer = vec![0_u8; 64 * 1024];
    let result = loop {
        if LATEST.load(Ordering::Acquire) != ticket {
            break Err("ANALYSIS_CANCELLED".to_owned());
        }
        if began.elapsed() > MAX_DECODE {
            break Err("ANALYSIS_TIMEOUT".to_owned());
        }
        match stdout.read(&mut buffer) {
            Ok(0) => break Ok(()),
            Ok(read) => reader.feed(&buffer[..read]),
            Err(error) => break Err(error.to_string()),
        }
    };
    let _ = child.kill();
    let _ = child.wait();
    result?;
    let (windows, map) = reader.finish();
    if windows.is_empty() {
        return Err("ANALYSIS_NO_AUDIO".into());
    }
    Ok((windows, map))
}

/// The answer to `song_analysis`: a 16-byte head (frames per second, bands per
/// frame, frames, shape steps; u32 little-endian each), the shape, the map.
fn pack(shape: &[u8], map: &[u8]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(16 + shape.len() + map.len());
    for value in [MAP_FPS, BANDS_COUNT, map.len() / BANDS_COUNT, shape.len()] {
        bytes.extend_from_slice(&(value as u32).to_le_bytes());
    }
    bytes.extend_from_slice(shape);
    bytes.extend_from_slice(map);
    bytes
}

fn analyse(path: &Path, ticket: u64) -> Result<Vec<u8>, String> {
    let audio = path
        .extension()
        .is_some_and(|extension| is_audio_extension(&extension.to_string_lossy()));
    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !path.is_absolute() || !metadata.is_file() || !audio {
        return Err("ANALYSIS_NOT_A_SONG".into());
    }
    let mut hash = blake3::Hasher::new();
    hash.update(ANALYSIS_VERSION);
    hash.update(super::library::identity(path, &metadata).as_bytes());
    let key = hash.finalize().to_hex()[..32].to_owned();
    let file = super::library::library_cache_dir()?.join("songs").join(format!("{key}.bin"));
    if let Ok(bytes) = fs::read(&file) {
        if bytes.len() >= 16 + SHAPE_STEPS {
            return Ok(bytes);
        }
    }
    let (windows, map) = decode(path, ticket)?;
    let bytes = pack(&shape_from_windows(&windows, SHAPE_STEPS), &map);
    if let Some(folder) = file.parent() {
        let _ = fs::create_dir_all(folder);
    }
    let _ = write_atomic(&file, &bytes, false);
    Ok(bytes)
}

/// The song's shape and map (see `pack`). Asking for another song stops the
/// decode of the one before.
#[tauri::command]
pub async fn song_analysis(path: String) -> Result<tauri::ipc::Response, String> {
    let ticket = LATEST.fetch_add(1, Ordering::AcqRel) + 1;
    tauri::async_runtime::spawn_blocking(move || analyse(Path::new(&path), ticket))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pcm(samples: impl Iterator<Item = f32>) -> Vec<u8> {
        samples.flat_map(|value| ((value * 32767.0) as i16).to_le_bytes()).collect()
    }

    #[test]
    fn the_loudest_part_of_a_song_reaches_the_top() {
        let shape = shape_from_windows(&[0.5, 0.5, 0.05, 0.05], 2);
        assert_eq!(shape[0], 255);
        // 20 dB quieter, on a 48 dB scale.
        assert!((125..=140).contains(&shape[1]), "{shape:?}");
    }

    #[test]
    fn silence_and_nothing_draw_flat() {
        assert_eq!(shape_from_windows(&[0.0; 10], 4), vec![0; 4]);
        assert_eq!(shape_from_windows(&[], 3), vec![0; 3]);
        assert!(shape_from_windows(&[0.5], 0).is_empty());
    }

    #[test]
    fn a_short_song_still_fills_every_step() {
        let shape = shape_from_windows(&[0.1, 0.8], SHAPE_STEPS);
        assert_eq!(shape.len(), SHAPE_STEPS);
        assert!(shape[0] < shape[SHAPE_STEPS - 1]);
        assert_eq!(shape[SHAPE_STEPS - 1], 255);
    }

    #[test]
    fn the_map_has_a_frame_every_fiftieth_of_a_second() {
        let mut reader = Reader::new();
        let two_seconds = pcm((0..RATE * 2).map(|_| 0.0));
        let (first, second) = two_seconds.split_at(1001);
        reader.feed(first);
        reader.feed(second);
        let (windows, map) = reader.finish();
        assert_eq!(windows.len(), 40);
        assert_eq!(map.len(), 2 * MAP_FPS * BANDS_COUNT);
        assert!(map.iter().all(|&value| value == 0), "silence maps to nothing");
    }

    #[test]
    fn a_tone_lights_its_own_band_and_starts_where_it_starts() {
        // One second of silence, then one second of 1 kHz.
        let samples = (0..RATE * 2).map(|index| {
            if index < RATE { 0.0 } else { 0.5 * (2.0 * std::f32::consts::PI * 1000.0 * index as f32 / RATE as f32).sin() }
        });
        let mut reader = Reader::new();
        reader.feed(&pcm(samples));
        let (_, map) = reader.finish();
        let frame = |k: usize| &map[k * BANDS_COUNT..(k + 1) * BANDS_COUNT];
        let edges = build_band_indices(RATE as u32);
        let bin = 1000 * FFT_SIZE / RATE;
        let band = (0..BANDS_COUNT).find(|&band| edges[band] <= bin && bin < edges[band + 1].max(edges[band] + 1)).unwrap();
        let loudest = |k: usize| (0..BANDS_COUNT).max_by_key(|&b| frame(k)[b]).unwrap();
        assert_eq!(loudest(75), band, "{:?}", frame(75));
        assert!(frame(75)[band] > 200);
        // Well before the tone the frames are silent; the map is on time.
        assert!(frame(45).iter().all(|&value| value < 20), "{:?}", frame(45));
        assert!(frame(52)[band] > 150, "{:?}", frame(52));
    }

    #[test]
    fn the_answer_carries_its_own_layout() {
        let bytes = pack(&[1, 2, 3], &[9; BANDS_COUNT * 2]);
        let word = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
        assert_eq!((word(0), word(4), word(8), word(12)), (MAP_FPS, BANDS_COUNT, 2, 3));
        assert_eq!(&bytes[16..19], &[1, 2, 3]);
        assert_eq!(bytes.len(), 16 + 3 + BANDS_COUNT * 2);
    }
}
