# Remixwell

A simple, Clipchamp-style Windows video editor for lyric videos: photos and video clips on a timeline, GPU filters and
effects, built-in transitions, timed lyrics and audio mastering.

## Run

```powershell
npm install
npm run app      # desktop app (Vite dev server + Electron)
npm run dev      # browser only, http://127.0.0.1:5173
npm test
npm run pack     # no-install app: release/win-unpacked/Remixwell.exe (copy the whole folder anywhere)
npm run portable # single self-extracting Remixwell .exe in release/ (slower to start)
npm run dist     # Windows installer in release/
```

Export uses ffmpeg: `vendor/ffmpeg/ffmpeg.exe` when present (copied into the packaged app's `resources/ffmpeg`, see
`vendor/ffmpeg/README.txt`), otherwise ffmpeg on PATH.

End-to-end check (builds a project, masters, exports, saves; dev server must be running):

```powershell
$env:VITE_DEV_SERVER_URL='http://127.0.0.1:5173'; $env:REMIXWELL_SELFTEST="$env:TEMP\selftest.mp4"; npx electron .
```

For repeatable runs (e.g. to compare exports frame by frame), `REMIXWELL_SELFTEST_OPTS` takes JSON:
`{"media":{"photo":"…","clip":"….mp4","webm":"….webm","song":"….wav"},"res":"1080","fps":60,"encoder":"x264","quality":"best","seek":false}`
(`seek: true` forces the old `<video>`-seeking decode path). The console prints a per-stage timing line for each export.
For your own footage, `"media":{"files":["….jpg","….mp4","….mov","….wav"]}` puts every photo and clip on the timeline
in order and uses the audio file as the song. More options: `"edits":true` (second clip at 50% volume, third trimmed,
fourth split: a clip-audio check), `"copies":true` (duplicates the first two clips right after themselves and leaves out the lyrics, so the
copies' frames can be compared with the originals'), `"edges":true` (1 s crossfade from black at the start and to black at the end), `"muteAll":true`
(every clip's own sound off), `"audioBalance":-1..1`, and `"checks":true` (also cancels a second export part-way
and checks its file is deleted, then reopens the saved project and checks it relinks with its mastering settings),
`"relink":{"project":"….remixwell","locate":"…"}` (opens a project whose media folder was moved, expects every file
missing, locates one at the given path and expects the rest to be found with it, then exports), and
`"quality":"lossless"` (x264 at QP 0, so two runs can be compared exactly with `framemd5`).
The log names each clip's decode path: "decoding in order (WebCodecs)", or "seeking instead … (reason)".
Run it against a build (`npm run build`, then leave `VITE_DEV_SERVER_URL` unset) when editing code meanwhile: the dev
server's hot reload restarts the test.

### How export is fast

1. **Video clips decode in order** with WebCodecs (GPU hardware decode), not by seeking a `<video>` per frame. MP4/MOV
   are demuxed directly (mp4box), reading the index and then the sample data in windows with range requests, so file
   size doesn't matter; WebM/MKV are first stream-copied into a temporary MP4 by ffmpeg. Rotated phone clips
   are decoded as stored and turned upright in the media shader (from the track matrix). Anything WebCodecs can't
   decode (or a mirrored track) falls back to seeking. Frames match the seeking path bit for bit for unrotated H.264.
2. **The GPU packs the encoder's input**: the float frame is converted to BT.709 limited-range YUV 4:2:0 (8-bit, or
   10-bit for x265 / HEVC NVENC) with dither in code values, so ffmpeg encodes it untouched and each frame is 3 MB
   instead of 8 MB of RGBA.
3. **Nothing waits for the GPU**: readback goes through pixel buffers with fences, three frames in flight.
4. **ffmpeg stays fed**: frames queue in the main process (~96 MB budget), each released on its own write, and ffmpeg
   runs at above-normal priority (Windows otherwise ran x264 at ~60-70% of its speed).

Measured on an i7-9700K + RTX 2080, 18 s project at 1080p60 (photo, H.264 clip, VP9 WebM, lyrics, transitions):
x264 Best 154 s → 39 s (now limited by x264 itself, ~30–40 fps); NVENC 17 s (faster than real time).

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
| `src/export` | Offscreen frame-accurate export renderer (pipelined; see above) |
| `electron` | Desktop shell, ffmpeg export service, `media://` file streaming, project dialogs |

The previous app lives in `../Remixwell_Old` for reference.

## Status

Done: layout, media import (image/video/audio), magnetic video track (add, reorder, trim, split, delete, undo),
per-clip effect stacks with live library thumbnails, framing + Ken Burns motion, 14 transitions, song track with
waveform, playback. Lyrics: paste/import LRC or text, editable lines, tap-to-sync, lyric track, 8 looks, full style
controls, 16 Google fonts. Mastering: presets, loudness targets, A/B, fine tuning, mastered WAV. Audio-reactive
effects. Clip audio: per-clip volume and mute, song vs clip balance, fades across transitions, mixed live in the
preview and offline (same envelope) for export. Export: 720p–4K, 24–60 fps, x264 / x265 / NVENC / AMF / QSV (whatever works on the PC), BT.709, AAC 320k from
the mastered mix. Projects: save/open `.remixwell` (media referenced by path; missing files flagged).

Next: see [ROADMAP.md](ROADMAP.md).
