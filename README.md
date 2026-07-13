# Converter

A native macOS app for converting images and media, with full control over metadata — and previews of every file you drop in.

- **Images** — HEIC / HEIF / JPG / PNG / TIFF / WEBP / … → **JPG** or **PNG** (quality slider)
- **Audio & video** — MPEG / MP4 / MOV / MKV / … → **MP3** / **WAV** / **M4A** / **FLAC** (extracts the audio track)
- **Metadata** — view every EXIF / ID3 tag, edit the common ones (artist, copyright, description, date, camera, title/album/…), remove GPS location, or strip everything on convert
- **Previews** — thumbnails for images (incl. HEIC, which browsers can't render), video poster frames, and a **SoundCloud-style waveform player** for audio (play, scrub, timeline)
- **Menu-bar mode** — a tray icon opens a compact popover with the same conversion, metadata and waveform tools; click the icon to toggle, click away to close, or pop out to the full window

Both the full window and the tray popover share one bundle and one engine — `main.tsx` picks the layout by window label (`App` vs `MenubarApp`), and both consume the same `useConverter()` hook, so behavior stays identical.

Drag files in (or browse), pick a target format per file, tweak metadata, and convert — individually or the whole queue at once. Output lands next to the original by default, or in a folder you choose.

## How it works

Converter is a thin UI over three battle-tested tools — it doesn't reimplement codecs:

| Job | Tool |
|-----|------|
| HEIC → JPG/PNG, thumbnails | `sips` (built into macOS) |
| Audio/video → MP3/WAV/M4A/FLAC, video posters | `ffmpeg` |
| Read / edit / strip metadata | `exiftool` (+ `ffmpeg` for audio tags) |

**Self-contained.** The `.app` bundles a static `ffmpeg` and a relocatable `exiftool` (its Perl script + module tree, run via the system `/usr/bin/perl`). At runtime the `Tools` resolver prefers the bundled copies from the app's `Resources` folder and **falls back to a Homebrew/system install** if they're missing (e.g. in `tauri dev`). So it runs on a clean Mac with no Homebrew. `sips` is part of every macOS.

> macOS GUI apps do **not** inherit your shell's `PATH`, so every binary is addressed by absolute path — bundled first, then `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`.

### Architecture

```
React + shadcn/ui (TypeScript)      src/
        │  invoke("probe" | "convert" | "thumbnail")
        ▼
Rust commands (src-tauri/src/lib.rs)
        │
media.rs  ──►  Tools ──►  ffmpeg · exiftool (bundled | system) · sips
```

## Develop

```bash
bun install
bun run tauri dev      # hot reload; uses your Homebrew ffmpeg/exiftool
```

Building from source needs `ffmpeg` + `exiftool` available (for tests and to (re)populate `src-tauri/resources/`): `brew install ffmpeg exiftool`.

## Build a distributable

```bash
bun run tauri build    # .app + .dmg in src-tauri/target/release/bundle/
```

The bundled binaries live in `src-tauri/resources/` (`ffmpeg` ≈ 63 MB, `exiftool` ≈ 39 MB) and are declared under `bundle.resources` in `tauri.conf.json`. They're vendored so the build is self-contained; regenerate them by copying a static arm64 `ffmpeg` and Homebrew's `exiftool` (`libexec/bin/exiftool` + `libexec/lib/perl5/`) into that folder.

> After (re)copying resources, run `chmod -R u+w src-tauri/resources`. Homebrew ships many exiftool files read-only, and `tauri dev` copies resources next to the dev binary — on the second run it can't overwrite read-only copies and fails with `Permission denied (os error 13)`.

> Bundled ffmpeg is an arm64 static build (Apple Silicon). A universal build would add Intel support.

## Tests

Integration tests generate real HEIC and MPEG fixtures and run them through the actual `probe` / `convert` / `thumbnail` code paths — including one that drives conversions through the **bundled** ffmpeg + exiftool:

```bash
cd src-tauri && cargo test
```

---

Part of the [okbrk](https://okbrk.com) app portfolio.
