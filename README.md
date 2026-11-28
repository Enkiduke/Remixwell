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
| `electron` | Desktop shell |

The previous app lives in `../Remixwell_Old` for reference.

## Status

Done: layout, media import (image/video/audio), magnetic video track (add, reorder, trim, split, delete, undo),
per-clip effect stacks with live library thumbnails, framing + Ken Burns motion, 14 transitions, song track with
waveform, playback. Lyrics: paste/import LRC or text, editable line list, tap-to-sync, lyric track with draggable
timing, 8 one-click looks + full style controls, 16 built-in Google fonts. Mastering: presets, loudness targets,
A/B with level match, fine-tune EQ/processing, mastered WAV download. Audio-reactive effects follow the audible mix.

Next: save/open projects, ffmpeg MP4 export, clip audio, keyboard shortcut help.
