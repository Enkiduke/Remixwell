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
| `src/audio`, `src/mastering` | Audio engine, audio-reactive analysis, mastering DSP |
| `src/lyrics` | LRC parser and lyric renderer |
| `src/ui` | React + Fluent UI v9 interface |
| `electron` | Desktop shell |
| `port` | Old UI pieces (lyric editor, mastering panel) waiting to be restyled and wired in |

The previous app lives in `../Remixwell_Old` for reference.

## Status

Done: layout, media import (image/video/audio), magnetic video track (add, reorder, trim, split, delete, undo),
per-clip effect stacks with live library thumbnails, framing + Ken Burns motion, 14 transitions, song track with
waveform, playback.

Next: lyric editor + lyric track, mastering panel, audio-reactive wiring, save/open projects, ffmpeg MP4 export.
