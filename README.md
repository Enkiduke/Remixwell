# Remixwell

A simple, Clipchamp-style Windows video editor for lyric videos: photos and video clips on a timeline, GPU filters and
effects, built-in transitions, timed lyrics and audio mastering.

## Run

```powershell
npm install
npm run app      # desktop app (Vite dev server + Electron)
npm run dev      # browser only, http://127.0.0.1:5173
npm test
npm run dist     # Windows installer in release/
```

Export uses ffmpeg: either on PATH or `vendor/ffmpeg/ffmpeg.exe` (copied into the installed app's resources).

End-to-end check (builds a project, masters, exports, saves; dev server must be running):

```powershell
$env:VITE_DEV_SERVER_URL='http://127.0.0.1:5173'; $env:REMIXWELL_SELFTEST="$env:TEMP\selftest.mp4"; npx electron .
```

## Layout

| Folder | What |
| --- | --- |
| `src/project` | Project model, editor store (undo/redo), timeline maths, media import |
| `src/render` | GPU compositor: media -> effect stack -> transition -> lyric overlay |
| `src/effects` | Effect definitions (data + GLSL), registry |
| `src/player` | Transport: song clock, playback loop |
| `src/audio`, `src/mastering` | Audio engine, audio-reactive analysis, mastering DSP and controller |
| `src/lyrics` | LRC parser, lyric renderer, default style and one-click looks |
| `src/ui` | React + Fluent UI v9 interface |
| `src/export` | Offscreen frame-accurate export renderer |
| `electron` | Desktop shell, ffmpeg export service, `media://` file streaming, project dialogs |

The previous app lives in `../Remixwell_Old` for reference.

## Status

Done: layout, media import (image/video/audio), magnetic video track (add, reorder, trim, split, delete, undo),
per-clip effect stacks with live library thumbnails, framing + Ken Burns motion, 14 transitions, song track with
waveform, playback. Lyrics: paste/import LRC or text, editable lines, tap-to-sync, lyric track, 8 looks, full style
controls, 16 Google fonts. Mastering: presets, loudness targets, A/B, fine tuning, mastered WAV. Audio-reactive
effects. Export: 720p–4K, 24–60 fps, x264 / x265 / NVENC / AMF / QSV (whatever works on the PC), BT.709, AAC 320k from
the mastered mix. Projects: save/open `.remixwell` (media referenced by path; missing files flagged).

Next: faster export (async readback / WebCodecs decode), clip audio, relink missing media, bundled ffmpeg.
