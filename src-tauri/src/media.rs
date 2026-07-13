//! Media probing + conversion engine.
//!
//! Images      -> sips (built-in) for HEIC/JPG/PNG, then exiftool for metadata.
//! Audio/Video -> ffmpeg for MP3/WAV/M4A/FLAC, with metadata via ffmpeg flags.
//! Thumbnails  -> sips (images) / ffmpeg (video + embedded cover art).
//!
//! Binaries are resolved through [`Tools`], which prefers copies bundled inside
//! the app's Resources folder (so it runs on a clean Mac with no Homebrew) and
//! falls back to the system PATH. macOS GUI apps do NOT inherit the shell PATH,
//! so bundled/system binaries are always addressed by absolute path.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Image,
    Audio,
    Video,
    Other,
}

#[derive(Serialize)]
pub struct MetaTag {
    pub name: String,
    pub value: String,
}

#[derive(Serialize)]
pub struct MetaGroup {
    pub group: String,
    pub tags: Vec<MetaTag>,
}

/// A curated, writable field surfaced in the editor, pre-filled with the
/// file's current value. `input` is "text" (free edit) or "gps" (clear-only).
#[derive(Serialize)]
pub struct EditField {
    pub key: String,
    pub label: String,
    pub value: String,
    pub input: String,
}

#[derive(Serialize)]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub kind: MediaKind,
    pub format: String,
    pub mime: String,
    pub targets: Vec<String>,
    pub metadata: Vec<MetaGroup>,
    pub editable: Vec<EditField>,
}

#[derive(Deserialize)]
pub struct KeyVal {
    pub key: String,
    pub value: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertJob {
    pub path: String,
    pub kind: MediaKind,
    pub target: String,
    pub quality: Option<u8>,
    pub output_dir: Option<String>,
    pub strip_all: bool,
    #[allow(dead_code)]
    pub keep_metadata: bool,
    pub edits: Vec<KeyVal>,
    pub overwrite: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertResult {
    pub output_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioPreview {
    /// data: URL of a compact mono mp3 for playback in the webview
    pub src: String,
    /// normalized 0..1 waveform peaks (one per bucket)
    pub peaks: Vec<f32>,
    pub duration: f64,
}

// ---------------------------------------------------------------------------
// tool resolution: bundled (Resources) first, then system PATH
// ---------------------------------------------------------------------------

fn resolve_bin(name: &str) -> String {
    let candidates = [
        format!("/opt/homebrew/bin/{name}"),
        format!("/usr/local/bin/{name}"),
        format!("/usr/bin/{name}"),
        format!("/bin/{name}"),
    ];
    for c in candidates.iter() {
        if Path::new(c).exists() {
            return c.clone();
        }
    }
    name.to_string()
}

/// Best-effort: make sure a bundled binary is executable (resource copies may
/// lose their exec bit). Ignored if the file is read-only (signed bundle).
fn ensure_exec(p: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = std::fs::metadata(p) {
        if meta.permissions().mode() & 0o111 == 0 {
            let _ = std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o755));
        }
    }
}

/// Resolved external tools. `exiftool` may be a bundled Perl script (run via
/// `/usr/bin/perl <script>`) or a system binary, hence the program + prefix.
pub struct Tools {
    ffmpeg: String,
    sips: String,
    exiftool_prog: String,
    exiftool_pre: Vec<String>,
}

impl Tools {
    /// Resolve tools given the app's Resources dir (None = system only).
    pub fn resolve(resource_dir: Option<&Path>) -> Self {
        let ffmpeg = resource_dir
            .map(|r| r.join("resources/ffmpeg"))
            .filter(|p| p.exists())
            .map(|p| {
                ensure_exec(&p);
                p.to_string_lossy().into_owned()
            })
            .unwrap_or_else(|| resolve_bin("ffmpeg"));

        // sips ships with every macOS.
        let sips = if Path::new("/usr/bin/sips").exists() {
            "/usr/bin/sips".to_string()
        } else {
            resolve_bin("sips")
        };

        let bundled_et = resource_dir
            .map(|r| r.join("resources/exiftool/exiftool"))
            .filter(|p| p.exists());
        let (exiftool_prog, exiftool_pre) = match bundled_et {
            // Run the bundled script on the system Perl that macOS provides.
            Some(script) => (
                "/usr/bin/perl".to_string(),
                vec![script.to_string_lossy().into_owned()],
            ),
            None => (resolve_bin("exiftool"), Vec::new()),
        };

        Tools {
            ffmpeg,
            sips,
            exiftool_prog,
            exiftool_pre,
        }
    }

    /// System-only tools (used by tests).
    #[cfg(test)]
    pub fn system() -> Self {
        Self::resolve(None)
    }

    fn run_ffmpeg(&self, args: &[String]) -> Result<String, String> {
        run(&self.ffmpeg, args)
    }

    fn run_sips(&self, args: &[String]) -> Result<String, String> {
        run(&self.sips, args)
    }

    fn run_exiftool(&self, args: &[String]) -> Result<String, String> {
        let mut a = self.exiftool_pre.clone();
        a.extend_from_slice(args);
        run(&self.exiftool_prog, &a)
    }

    /// Run ffmpeg and return raw stdout bytes (for piped PCM).
    fn run_ffmpeg_bytes(&self, args: &[String]) -> Result<Vec<u8>, String> {
        run_bytes(&self.ffmpeg, args)
    }
}

fn run(bin: &str, args: &[String]) -> Result<String, String> {
    let output = Command::new(bin)
        .args(args)
        .output()
        .map_err(|e| format!("could not launch {bin}: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail: String = stderr
            .trim()
            .lines()
            .rev()
            .take(4)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n");
        return Err(format!(
            "{} failed: {}",
            Path::new(bin).file_name().and_then(|s| s.to_str()).unwrap_or(bin),
            if tail.is_empty() { "unknown error".into() } else { tail }
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// Like `run`, but returns raw stdout bytes (binary-safe).
fn run_bytes(bin: &str, args: &[String]) -> Result<Vec<u8>, String> {
    let output = Command::new(bin)
        .args(args)
        .output()
        .map_err(|e| format!("could not launch {bin}: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "{} failed: {}",
            Path::new(bin).file_name().and_then(|s| s.to_str()).unwrap_or(bin),
            stderr.trim().lines().last().unwrap_or("unknown error")
        ));
    }
    Ok(output.stdout)
}

// ---------------------------------------------------------------------------
// classification helpers
// ---------------------------------------------------------------------------

fn ext_of(path: &str) -> String {
    Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase()
}

fn kind_from_ext(path: &str) -> MediaKind {
    match ext_of(path).as_str() {
        "heic" | "heif" | "jpg" | "jpeg" | "png" | "tiff" | "tif" | "webp" | "bmp" | "gif" => {
            MediaKind::Image
        }
        "mp3" | "wav" | "m4a" | "aac" | "flac" | "ogg" | "oga" | "opus" | "aiff" | "aif" | "wma" => {
            MediaKind::Audio
        }
        "mpeg" | "mpg" | "mpe" | "mp4" | "m4v" | "mov" | "mkv" | "avi" | "webm" | "wmv"
        | "flv" | "m2ts" | "mts" | "ts" | "3gp" | "3g2" | "ogv" | "vob" => MediaKind::Video,
        _ => MediaKind::Other,
    }
}

fn kind_from_mime(mime: &str) -> Option<MediaKind> {
    if mime.starts_with("image/") {
        Some(MediaKind::Image)
    } else if mime.starts_with("audio/") {
        Some(MediaKind::Audio)
    } else if mime.starts_with("video/") {
        Some(MediaKind::Video)
    } else {
        None
    }
}

fn targets_for(kind: MediaKind) -> Vec<String> {
    match kind {
        MediaKind::Image => vec!["jpg".into(), "png".into()],
        MediaKind::Audio | MediaKind::Video => {
            vec!["mp3".into(), "wav".into(), "m4a".into(), "flac".into()]
        }
        MediaKind::Other => vec![],
    }
}

fn value_to_string(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::Bool(b) => b.to_string(),
        serde_json::Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// First non-empty value among the given tag names, searching the flat map.
fn find(flat: &HashMap<String, String>, names: &[&str]) -> String {
    for n in names {
        if let Some(v) = flat.get(*n) {
            if !v.trim().is_empty() {
                return v.clone();
            }
        }
    }
    String::new()
}

fn editable_for(kind: MediaKind, flat: &HashMap<String, String>) -> Vec<EditField> {
    let text = |key: &str, label: &str, value: String| EditField {
        key: key.into(),
        label: label.into(),
        value,
        input: "text".into(),
    };
    match kind {
        MediaKind::Image => vec![
            text("Artist", "Artist / Author", find(flat, &["Artist", "Creator", "By-line"])),
            text("Copyright", "Copyright", find(flat, &["Copyright", "Rights"])),
            text(
                "ImageDescription",
                "Description",
                find(flat, &["ImageDescription", "Description", "Caption-Abstract"]),
            ),
            text(
                "DateTimeOriginal",
                "Date taken (YYYY:MM:DD HH:MM:SS)",
                find(flat, &["DateTimeOriginal", "CreateDate", "DateCreated"]),
            ),
            text("Make", "Camera make", find(flat, &["Make"])),
            text("Model", "Camera model", find(flat, &["Model"])),
            EditField {
                key: "gps".into(),
                label: "Location (GPS)".into(),
                value: find(flat, &["GPSPosition", "GPSLatitude"]),
                input: "gps".into(),
            },
        ],
        MediaKind::Audio | MediaKind::Video => vec![
            text("title", "Title", find(flat, &["Title"])),
            text("artist", "Artist", find(flat, &["Artist", "Author"])),
            text("album", "Album", find(flat, &["Album"])),
            text("date", "Year", find(flat, &["Year", "Date", "RecordedDate"])),
            text("genre", "Genre", find(flat, &["Genre"])),
            text("track", "Track", find(flat, &["Track", "TrackNumber"])),
            text("comment", "Comment", find(flat, &["Comment"])),
        ],
        MediaKind::Other => vec![],
    }
}

// ---------------------------------------------------------------------------
// probe
// ---------------------------------------------------------------------------

pub fn probe_file(tools: &Tools, path: &str) -> Result<FileInfo, String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("file not found: {path}"));
    }
    let name = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();
    let size = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);

    let args: Vec<String> = vec!["-json".into(), "-g0".into(), "-a".into(), path.into()];

    let (mut groups, flat, mime, file_type) = match tools.run_exiftool(&args) {
        Ok(json) => parse_exif(&json),
        Err(_) => (Vec::new(), HashMap::new(), String::new(), String::new()),
    };

    let kind = kind_from_mime(&mime).unwrap_or_else(|| kind_from_ext(path));
    let format = if !file_type.is_empty() {
        file_type
    } else {
        ext_of(path).to_uppercase()
    };

    // Ensure a stable group ordering: File first, then the rest.
    groups.sort_by(|a, b| {
        let rank = |g: &str| match g {
            "File" => 0,
            "Composite" => 9,
            _ => 5,
        };
        rank(&a.group)
            .cmp(&rank(&b.group))
            .then(a.group.cmp(&b.group))
    });

    Ok(FileInfo {
        path: path.to_string(),
        name,
        size,
        kind,
        format,
        mime,
        targets: targets_for(kind),
        metadata: groups,
        editable: editable_for(kind, &flat),
    })
}

/// Returns (display groups, flat tag map, mime, file_type).
fn parse_exif(json: &str) -> (Vec<MetaGroup>, HashMap<String, String>, String, String) {
    let parsed: serde_json::Value = match serde_json::from_str(json) {
        Ok(v) => v,
        Err(_) => return (Vec::new(), HashMap::new(), String::new(), String::new()),
    };
    let obj = parsed
        .as_array()
        .and_then(|a| a.first())
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();

    let mut groups: Vec<MetaGroup> = Vec::new();
    let mut flat: HashMap<String, String> = HashMap::new();
    let mut mime = String::new();
    let mut file_type = String::new();

    for (group, val) in obj.iter() {
        if group == "SourceFile" || group == "ExifTool" {
            continue;
        }
        let Some(tags) = val.as_object() else { continue };
        let mut out_tags: Vec<MetaTag> = Vec::new();
        for (name, v) in tags.iter() {
            let sval = value_to_string(v);
            flat.entry(name.clone()).or_insert_with(|| sval.clone());
            if name == "MIMEType" {
                mime = sval.clone();
            }
            if name == "FileType" && file_type.is_empty() {
                file_type = sval.clone();
            }
            out_tags.push(MetaTag {
                name: name.clone(),
                value: sval,
            });
        }
        out_tags.sort_by(|a, b| a.name.cmp(&b.name));
        if !out_tags.is_empty() {
            groups.push(MetaGroup {
                group: group.clone(),
                tags: out_tags,
            });
        }
    }

    (groups, flat, mime, file_type)
}

// ---------------------------------------------------------------------------
// thumbnail -> base64 data URL
// ---------------------------------------------------------------------------

static THUMB_SEQ: AtomicU64 = AtomicU64::new(0);
static AUDIO_SEQ: AtomicU64 = AtomicU64::new(0);

pub fn thumbnail(tools: &Tools, path: &str) -> Result<String, String> {
    if !Path::new(path).exists() {
        return Err(format!("file not found: {path}"));
    }
    let seq = THUMB_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = std::env::temp_dir().join(format!("converter-thumb-{}-{}.jpg", std::process::id(), seq));
    let tmp_str = tmp.to_string_lossy().into_owned();

    let result = match kind_from_ext(path) {
        MediaKind::Image => tools.run_sips(&[
            "-Z".into(), "512".into(),
            "-s".into(), "format".into(), "jpeg".into(),
            path.into(), "--out".into(), tmp_str.clone(),
        ]),
        MediaKind::Video => tools.run_ffmpeg(&[
            "-y".into(), "-i".into(), path.into(),
            "-frames:v".into(), "1".into(),
            "-vf".into(), "scale=512:-2".into(),
            tmp_str.clone(),
        ]),
        // Extract embedded cover art if the audio file has one; errors otherwise.
        MediaKind::Audio => tools.run_ffmpeg(&[
            "-y".into(), "-i".into(), path.into(),
            "-an".into(), "-frames:v".into(), "1".into(),
            tmp_str.clone(),
        ]),
        MediaKind::Other => Err("no preview available".into()),
    };

    let encoded = result.and_then(|_| {
        std::fs::read(&tmp).map_err(|e| format!("read thumbnail: {e}"))
    });
    let _ = std::fs::remove_file(&tmp);
    let bytes = encoded?;

    use base64::Engine;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:image/jpeg;base64,{b64}"))
}

// ---------------------------------------------------------------------------
// audio preview: waveform peaks + a compact playable source
// ---------------------------------------------------------------------------

pub fn audio_preview(tools: &Tools, path: &str) -> Result<AudioPreview, String> {
    if !Path::new(path).exists() {
        return Err(format!("file not found: {path}"));
    }

    // Waveform: decode to mono s16 PCM at a low rate, then bucket into peaks.
    const RATE: usize = 4000;
    const BUCKETS: usize = 800;
    let pcm = tools.run_ffmpeg_bytes(&[
        "-v".into(), "quiet".into(),
        "-i".into(), path.into(),
        "-ac".into(), "1".into(),
        "-ar".into(), RATE.to_string(),
        "-f".into(), "s16le".into(),
        "-".into(),
    ])?;
    let n_samples = pcm.len() / 2;
    if n_samples == 0 {
        return Err("no audio track to preview".into());
    }
    let duration = n_samples as f64 / RATE as f64;
    let bucket = (n_samples / BUCKETS).max(1);
    let mut peaks: Vec<f32> = Vec::with_capacity(BUCKETS + 1);
    let mut i = 0usize;
    while i < n_samples {
        let end = (i + bucket).min(n_samples);
        let mut max = 0i32;
        for s in i..end {
            let sample = i16::from_le_bytes([pcm[s * 2], pcm[s * 2 + 1]]) as i32;
            let a = sample.abs();
            if a > max {
                max = a;
            }
        }
        peaks.push(max as f32 / 32768.0);
        i = end;
    }

    // Playback: transcode to a compact mono mp3 the webview can stream, as a data URL.
    let seq = AUDIO_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = std::env::temp_dir().join(format!("converter-audio-{}-{}.mp3", std::process::id(), seq));
    let tmp_str = tmp.to_string_lossy().into_owned();
    let enc = tools.run_ffmpeg(&[
        "-y".into(), "-v".into(), "quiet".into(),
        "-i".into(), path.into(),
        "-ac".into(), "1".into(),
        "-c:a".into(), "libmp3lame".into(),
        "-b:a".into(), "96k".into(),
        tmp_str.clone(),
    ]);
    let read = enc.and_then(|_| std::fs::read(&tmp).map_err(|e| format!("read preview: {e}")));
    let _ = std::fs::remove_file(&tmp);
    let bytes = read?;

    use base64::Engine;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(AudioPreview {
        src: format!("data:audio/mpeg;base64,{b64}"),
        peaks,
        duration,
    })
}

// ---------------------------------------------------------------------------
// convert
// ---------------------------------------------------------------------------

fn unique_path(dir: &Path, stem: &str, ext: &str, overwrite: bool) -> PathBuf {
    let base = dir.join(format!("{stem}.{ext}"));
    if overwrite || !base.exists() {
        return base;
    }
    let mut i = 1;
    loop {
        let cand = dir.join(format!("{stem} ({i}).{ext}"));
        if !cand.exists() {
            return cand;
        }
        i += 1;
    }
}

pub fn convert_file(tools: &Tools, job: ConvertJob) -> Result<ConvertResult, String> {
    let input = Path::new(&job.path);
    if !input.exists() {
        return Err(format!("file not found: {}", job.path));
    }
    let parent = input
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let out_dir = match &job.output_dir {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => parent,
    };
    std::fs::create_dir_all(&out_dir).map_err(|e| format!("could not create output folder: {e}"))?;

    let stem = input
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("output")
        .to_string();
    let ext = job.target.to_lowercase();
    let output = unique_path(&out_dir, &stem, &ext, job.overwrite);
    let output_str = output.to_string_lossy().to_string();

    match job.kind {
        MediaKind::Image => convert_image(tools, &job, &output_str)?,
        MediaKind::Audio | MediaKind::Video => convert_audio(tools, &job, &output_str)?,
        MediaKind::Other => return Err("unsupported file type".into()),
    }

    Ok(ConvertResult {
        output_path: output_str,
    })
}

fn convert_image(tools: &Tools, job: &ConvertJob, output: &str) -> Result<(), String> {
    let fmt = match job.target.to_lowercase().as_str() {
        "jpg" | "jpeg" => "jpeg",
        "png" => "png",
        other => return Err(format!("unsupported image target: {other}")),
    };
    let mut args: Vec<String> = vec!["-s".into(), "format".into(), fmt.into()];
    if fmt == "jpeg" {
        if let Some(q) = job.quality {
            args.push("-s".into());
            args.push("formatOptions".into());
            args.push(q.clamp(1, 100).to_string());
        }
    }
    args.push(job.path.clone());
    args.push("--out".into());
    args.push(output.into());
    tools.run_sips(&args)?;

    apply_image_metadata(tools, job, output)
}

fn apply_image_metadata(tools: &Tools, job: &ConvertJob, output: &str) -> Result<(), String> {
    if job.strip_all {
        // Remove everything, but copy Orientation back so the image isn't rotated.
        let args = vec![
            "-all=".into(),
            "-tagsFromFile".into(),
            "@".into(),
            "-Orientation".into(),
            "-m".into(),
            "-overwrite_original".into(),
            output.into(),
        ];
        tools.run_exiftool(&args)?;
        return Ok(());
    }

    if job.edits.is_empty() {
        return Ok(());
    }

    let mut args: Vec<String> = Vec::new();
    for e in &job.edits {
        if e.key == "gps" {
            args.push("-gps:all=".into());
        } else {
            args.push(format!("-{}={}", e.key, e.value));
        }
    }
    args.push("-m".into());
    args.push("-overwrite_original".into());
    args.push(output.into());
    tools.run_exiftool(&args)?;
    Ok(())
}

fn convert_audio(tools: &Tools, job: &ConvertJob, output: &str) -> Result<(), String> {
    let mut args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        job.path.clone(),
        "-vn".into(),
    ];

    match job.target.to_lowercase().as_str() {
        "mp3" => {
            args.push("-c:a".into());
            args.push("libmp3lame".into());
            // 100 (best) -> LAME -q:a 0, 1 (worst) -> 9. Default ~q2 (~190kbps VBR).
            let q = job
                .quality
                .map(|q| (((100 - q.clamp(1, 100) as i32) * 9) / 99).clamp(0, 9))
                .unwrap_or(2);
            args.push("-q:a".into());
            args.push(q.to_string());
        }
        "wav" => {
            args.push("-c:a".into());
            args.push("pcm_s16le".into());
        }
        "m4a" => {
            args.push("-c:a".into());
            args.push("aac".into());
            args.push("-b:a".into());
            args.push("192k".into());
        }
        "flac" => {
            args.push("-c:a".into());
            args.push("flac".into());
        }
        other => return Err(format!("unsupported audio target: {other}")),
    }

    if job.strip_all {
        args.push("-map_metadata".into());
        args.push("-1".into());
    } else {
        args.push("-map_metadata".into());
        args.push("0".into());
        for e in &job.edits {
            args.push("-metadata".into());
            args.push(format!("{}={}", e.key, e.value));
        }
    }

    args.push(output.into());
    tools.run_ffmpeg(&args)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// tests — exercise the real probe/convert paths against generated fixtures
// ---------------------------------------------------------------------------

#[cfg(test)]
impl Tools {
    fn ffmpeg_path(&self) -> &str {
        &self.ffmpeg
    }
    fn exiftool_is_bundled(&self) -> bool {
        self.exiftool_prog == "/usr/bin/perl" && !self.exiftool_pre.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmpdir(name: &str) -> PathBuf {
        let mut d = std::env::temp_dir();
        d.push(format!("converter-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn sh(bin: &str, args: &[&str]) {
        let a: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        run(&resolve_bin(bin), &a).unwrap_or_else(|e| panic!("{bin} setup step failed: {e}"));
    }

    fn read_tag(file: &str, tag: &str) -> String {
        run(
            &resolve_bin("exiftool"),
            &["-s3".into(), format!("-{tag}"), file.into()],
        )
        .unwrap()
        .trim()
        .to_string()
    }

    #[test]
    fn image_heic_convert_edit_and_strip() {
        let t = Tools::system();
        let dir = tmpdir("img");
        let png = dir.join("src.png");
        let heic = dir.join("src.heic");

        // generate an image, turn it into a real HEIC, tag it with metadata
        sh(
            "ffmpeg",
            &["-y", "-f", "lavfi", "-i", "color=c=red:s=80x60", "-frames:v", "1",
              png.to_str().unwrap()],
        );
        sh("sips", &["-s", "format", "heic", png.to_str().unwrap(), "--out", heic.to_str().unwrap()]);
        sh(
            "exiftool",
            &["-overwrite_original", "-Artist=Original Author",
              "-GPSLatitude=52.37", "-GPSLatitudeRef=N",
              "-GPSLongitude=4.9", "-GPSLongitudeRef=E",
              heic.to_str().unwrap()],
        );

        // probe surfaces kind, targets and pre-filled editable fields
        let info = probe_file(&t, heic.to_str().unwrap()).expect("probe heic");
        assert_eq!(info.kind, MediaKind::Image);
        assert!(info.targets.iter().any(|x| x == "jpg"));
        let artist = info.editable.iter().find(|f| f.key == "Artist").unwrap();
        assert_eq!(artist.value, "Original Author");

        // a thumbnail can be generated for the HEIC
        let thumb = thumbnail(&t, heic.to_str().unwrap()).expect("thumbnail heic");
        assert!(thumb.starts_with("data:image/jpeg;base64,"));
        assert!(thumb.len() > 100);

        // HEIC -> JPG, rewrite Artist, wipe GPS
        let res = convert_file(&t, ConvertJob {
            path: heic.to_string_lossy().into(),
            kind: MediaKind::Image,
            target: "jpg".into(),
            quality: Some(90),
            output_dir: Some(dir.to_string_lossy().into()),
            strip_all: false,
            keep_metadata: true,
            edits: vec![
                KeyVal { key: "Artist".into(), value: "Converter Test".into() },
                KeyVal { key: "gps".into(), value: String::new() },
            ],
            overwrite: true,
        })
        .expect("convert to jpg");
        assert!(Path::new(&res.output_path).exists());
        assert_eq!(read_tag(&res.output_path, "Artist"), "Converter Test");
        assert_eq!(read_tag(&res.output_path, "GPSLatitude"), "");

        // HEIC -> PNG, strip everything
        let res2 = convert_file(&t, ConvertJob {
            path: heic.to_string_lossy().into(),
            kind: MediaKind::Image,
            target: "png".into(),
            quality: None,
            output_dir: Some(dir.to_string_lossy().into()),
            strip_all: true,
            keep_metadata: false,
            edits: vec![],
            overwrite: true,
        })
        .expect("convert to png");
        assert!(Path::new(&res2.output_path).exists());
        assert_eq!(read_tag(&res2.output_path, "Artist"), "");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn audio_extract_from_mpeg() {
        let t = Tools::system();
        let dir = tmpdir("aud");
        let mpeg = dir.join("clip.mpeg");

        // a real MPEG-1 file with a video + audio stream
        sh(
            "ffmpeg",
            &["-y",
              "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
              "-f", "lavfi", "-i", "testsrc=size=64x48:rate=25:duration=1",
              "-map", "1:v", "-map", "0:a",
              "-c:v", "mpeg1video", "-pix_fmt", "yuv420p", "-c:a", "mp2",
              mpeg.to_str().unwrap()],
        );

        let info = probe_file(&t, mpeg.to_str().unwrap()).expect("probe mpeg");
        assert!(matches!(info.kind, MediaKind::Video | MediaKind::Audio));
        assert!(info.targets.iter().any(|x| x == "mp3"));

        // MPEG -> MP3 with an ID3 title
        let res = convert_file(&t, ConvertJob {
            path: mpeg.to_string_lossy().into(),
            kind: info.kind,
            target: "mp3".into(),
            quality: Some(80),
            output_dir: Some(dir.to_string_lossy().into()),
            strip_all: false,
            keep_metadata: true,
            edits: vec![KeyVal { key: "title".into(), value: "Converter Audio".into() }],
            overwrite: true,
        })
        .expect("convert to mp3");
        assert!(Path::new(&res.output_path).exists());
        assert_eq!(read_tag(&res.output_path, "Title"), "Converter Audio");

        // MPEG -> WAV, strip metadata
        let res2 = convert_file(&t, ConvertJob {
            path: mpeg.to_string_lossy().into(),
            kind: info.kind,
            target: "wav".into(),
            quality: None,
            output_dir: Some(dir.to_string_lossy().into()),
            strip_all: true,
            keep_metadata: false,
            edits: vec![],
            overwrite: true,
        })
        .expect("convert to wav");
        assert!(Path::new(&res2.output_path).exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn audio_preview_generates_peaks() {
        let t = Tools::system();
        let dir = tmpdir("preview");
        let wav = dir.join("tone.wav");
        // ffmpeg's sine source is quiet (~-21dB); boost so peaks are substantial
        sh("ffmpeg", &["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
                       "-af", "volume=10", "-ac", "2", wav.to_str().unwrap()]);

        let p = audio_preview(&t, wav.to_str().unwrap()).expect("audio preview");
        assert!(p.src.starts_with("data:audio/mpeg;base64,"));
        assert!(!p.peaks.is_empty(), "expected waveform peaks");
        assert!(p.peaks.iter().all(|&v| (0.0..=1.0).contains(&v)), "peaks normalized 0..1");
        assert!(p.peaks.iter().any(|&v| v > 0.3), "a loud tone should have real peaks");
        assert!((p.duration - 2.0).abs() < 0.2, "duration ~2s, got {}", p.duration);

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Point Tools at the project's bundled `resources/` (what the packaged
    /// app's resource dir contains) and prove real conversions run through the
    /// BUNDLED ffmpeg + BUNDLED exiftool — i.e. the clean-Mac, no-Homebrew path.
    #[test]
    fn bundled_binaries_convert() {
        let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        if !manifest.join("resources/ffmpeg").exists() {
            eprintln!("skipping: resources/ffmpeg not bundled yet");
            return;
        }
        let t = Tools::resolve(Some(&manifest));
        // must have selected the bundled binaries, not the system ones
        assert!(
            t.ffmpeg_path().contains("resources/ffmpeg"),
            "expected bundled ffmpeg, got {}",
            t.ffmpeg_path()
        );
        assert!(t.exiftool_is_bundled(), "expected bundled exiftool via /usr/bin/perl");

        let dir = tmpdir("bundled");

        // image: bundled exiftool writes the metadata edit on the output
        let png = dir.join("s.png");
        let heic = dir.join("s.heic");
        sh("ffmpeg", &["-y", "-f", "lavfi", "-i", "color=c=green:s=64x64", "-frames:v", "1",
                       png.to_str().unwrap()]);
        sh("sips", &["-s", "format", "heic", png.to_str().unwrap(), "--out", heic.to_str().unwrap()]);
        let img = convert_file(&t, ConvertJob {
            path: heic.to_string_lossy().into(),
            kind: MediaKind::Image,
            target: "jpg".into(),
            quality: Some(85),
            output_dir: Some(dir.to_string_lossy().into()),
            strip_all: false,
            keep_metadata: true,
            edits: vec![KeyVal { key: "Artist".into(), value: "Bundled ExifTool".into() }],
            overwrite: true,
        }).expect("bundled image convert");
        assert!(Path::new(&img.output_path).exists());
        assert_eq!(read_tag(&img.output_path, "Artist"), "Bundled ExifTool");

        // audio: bundled ffmpeg encodes MPEG -> MP3
        let mpeg = dir.join("c.mpeg");
        sh("ffmpeg", &["-y",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
            "-f", "lavfi", "-i", "testsrc=size=64x48:rate=25:duration=1",
            "-map", "1:v", "-map", "0:a", "-c:v", "mpeg1video", "-pix_fmt", "yuv420p",
            "-c:a", "mp2", mpeg.to_str().unwrap()]);
        let aud = convert_file(&t, ConvertJob {
            path: mpeg.to_string_lossy().into(),
            kind: MediaKind::Video,
            target: "mp3".into(),
            quality: Some(80),
            output_dir: Some(dir.to_string_lossy().into()),
            strip_all: false,
            keep_metadata: true,
            edits: vec![],
            overwrite: true,
        }).expect("bundled audio convert");
        assert!(Path::new(&aud.output_path).exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
