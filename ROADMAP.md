# Remixwell roadmap

Hand-off notes for continuing in a new chat: where the app stands, the decisions behind it, and the planned work in
priority order. Each item has a short "done when" so it can be picked up cold. Update this file as items land.

## Context for a new session

- **What it is:** a personal-use Windows app for lyric videos, styled after Microsoft Clipchamp: simple and clean.
  Your own photos and video clips on a timeline, with effects, transitions, synced lyrics and audio mastering.
- **Decided, don't revisit:**
  - No generated or pre-rendered "worlds" or backgrounds, only the user's own media.
  - Installer size doesn't matter; speed and output quality do.
  - The old app lives in `../Remixwell_Old`. Copy code from it; never import it.
- **Stack:** Electron 39, React 19, TypeScript, Vite 8, Fluent UI v9, zustand, vitest. Uses npm (pnpm isn't on PATH).
  - Rendering is a WebGL2 half-float effect pipeline.
  - Export goes through native ffmpeg.
  - Decoding uses WebCodecs, with mp4box for MP4/MOV.
- **Run:** `npm run app` for the desktop app, or `npm run dev` for browser-only UI work. Checks: `npm run typecheck`,
  `npm test`, `npm run build`.
- **End-to-end self-test:** see README. It builds a project, masters the song, exports, saves, and prints per-stage
  export timings. With `REMIXWELL_SELFTEST_OPTS` it uses fixed media, so two exports can be compared frame by frame
  with ffmpeg `psnr`/`ssim`/`framemd5`.
- **Where things are:** README "Layout". Key files:
  - `src/project/store.ts`: editor state and undo.
  - `src/render/Compositor.ts` and `src/render/gpu/GpuPipeline.ts`: rendering.
  - `src/export/exportVideo.ts` and `electron/exporter.cjs`: export.
  - `src/render/ClipDecoder.ts`: WebCodecs decoding.
  - `src/project/file.ts`: `.remixwell` project files.
- **Gotcha:** if Vite serves a module that doesn't match the source (seen once as an import silently missing), restart
  the dev server.

## Done so far

- **Editor:** Clipchamp-style layout, and import of images, video and audio.
- **Timeline:**
  - Magnetic video track: add, reorder, trim, split, delete.
  - Undo/redo.
  - Song track with a waveform, and a lyric track.
- **Clips:** effect stacks with live thumbnails, audio-reactive effects, framing, Ken Burns motion, and 14 transitions.
- **Lyrics:** paste or import LRC or plain text, tap-to-sync, 8 one-click looks, full style controls, 16 Google fonts.
- **Mastering:** presets, loudness targets, A/B comparison, fine tuning, and a mastered WAV download.
- **Export:**
  - 720p to 4K at 24/25/30/60 fps, using x264, x265 (10-bit) or NVENC, whichever pass a test encode on the PC.
  - BT.709 colour, AAC 320k from the mastered mix.
  - About 5× faster than at first: a 1080p60 Best export runs at roughly 30–40 fps, limited by x264.
- **Projects:** save and open `.remixwell` files. Media is referenced by path, and missing files are flagged.

## P0: try it for real (before building more)

Everything above was tested with generated media. These checks may turn up bugs that outrank everything below.

- [x] **Your own footage end to end.**
  - Use phone clips (H.264 and HEVC, portrait, 30/60 fps), a camera MOV, and a long song.
  - Done when they import, preview and export correctly. The export log should show "decoding in order (WebCodecs)"
    for each clip, or a known fallback reason.
  - 2026-11-28: run with the MARLOWE folder (two 1080p24 H.264 clips with AAC, two 5504×3072 photos, a 4:37 WAV) plus
    variants made from those clips with ffmpeg: portrait H.264 30 fps, HEVC 60 fps with a 90° matrix, H.264 with a
    90° matrix, and a MOV with PCM audio. All imported; the 4:37 export (8314 frames, 1080p30 x264) took 210 s. Each
    clip logs its decode path; the two rotated ones fell back to seeking ("rotated or mirrored track", P1 item 2) but
    came out the same way up as ffmpeg's own rotation. The self-test now takes any list of files (README).
- [ ] **Export panel by hand:** the Save dialog, Cancel partway (the partial file should be deleted), and the Play and
  Show in folder buttons.
  - Cancel: fixed and checked by the self-test (`"checks":true`). It used to leave the partial file behind on Windows,
    because the file was deleted while ffmpeg still had it open. The Save dialog, Play and Show in folder still need a
    hand check.
- [x] **Save, close, reopen** a project with real media: everything relinks, and the mastering settings come back.
  - Checked by the self-test (`"checks":true`): 9/9 assets relinked, clips identical, mastering strength restored, song
    reloaded. Not checked: closing and restarting the app in between.

## P1: core gaps

1. [x] **Clip audio.** Sound from video clips is currently muted everywhere.
   - Per-clip volume and mute, and a "song vs clip audio" balance.
   - Clip audio follows trims and splits, and fades across transitions.
   - Preview mixes it live. Export renders the mix offline (OfflineAudioContext), then masters it or mixes it with the
     mastered song, and writes the WAV that ffmpeg already takes.
   - Done when an exported clip's sound lines up with its picture and the levels match the preview.
   - Done 2026-11-28. One envelope (`src/audio/clipAudio.ts`) drives both mixes: the preview schedules it on the
     AudioContext clock (each clip's `<video>` goes through a gain node), and export renders it offline with clip
     sound decoded by ffmpeg, mixed beside the mastered song (the master itself is unchanged). Each clip has sound only
     inside its own span, so a transition fades the outgoing clip to half level at the cut and the incoming clip up from
     half. Checked on your clips (self-test `"edits":true`): all 5 segments (50% volume, trimmed, both halves of a split)
     land at 0.00 ms lag, level within 0.2%; the fade follows the envelope; the picture's best-matching source frame is
     the expected one (47.5 dB vs 42–45 dB for neighbours). Preview: the gain nodes follow the same envelope while
     playing. A clip started from pause begins ~0.25 s behind and is eased in by playback rate within ~3 s. Not
     measured: the preview's actual speaker output.
2. [x] **Rotated phone clips.** Clips with a rotation matrix in `tkhd` play correctly in the preview because `<video>`
   handles it, but export falls back to slow seeking.
   - Read the matrix in `ClipDecoder` and apply the rotation in the media shader or at texture upload.
   - Done when a portrait phone clip exports through WebCodecs with the same orientation as the preview.
   - Done 2026-11-28: `ClipDecoder` reads the matrix (quarter turns; mirrored tracks still seek) and the media shader
     samples the stored frame turned upright. Checked with clips made from yours (H.264 at 90°, 180° and 270°, HEVC 60
     fps at 90°, plus an unrotated portrait clip). All decode in order, same orientation as the seeking path (which
     uses the preview's `<video>` upload): 180° and unrotated are mostly bit-exact; 90°/270° are 46–48 dB PSNR,
     SSIM ≥ 0.989 (about one code level). The 50 s test project exported in 37 s instead of 240 s.
3. [x] **Relink missing media.** Projects flag files that moved, but there's no way to fix them.
   - Add a "Locate…" action on missing assets.
   - Bonus: once one file is relinked, search the same folder for the other missing files.
   - Done when a project whose media folder was moved can be fully restored from the UI.
   - Done 2026-11-28: a Locate… button on missing media (a file picker that starts at the old name, filtered to the
     kind). Relinking re-reads the file and then finds every other missing file of the same name in the new folder.
     Opening a project with missing files switches to Media and says what to do. Checked with the self-test's `relink`
     phase: a project whose media folder (photo, two clips, MOV, song) was renamed opened with 5/5 missing; one Locate
     relinked all 5, the song reloaded, and the project mastered, exported, saved and reopened with nothing missing.
     Not checked by hand: the native file picker and how the button looks in the desktop app.
4. [x] **Bundle ffmpeg.** Today export finds ffmpeg on PATH (`C:\Users\Casey\ffmpeg`, a 2020-11 build).
   - Put a current build in `vendor/ffmpeg/ffmpeg.exe` so `npm run dist` ships it, then re-check the encoder probe
     with it. A newer build may also bring AV1 NVENC (not on RTX 20xx) and faster x264/x265.
   - Done when the installed app exports on a PC without ffmpeg on PATH.
   - Done 2026-11-28 with ffmpeg 9.1 "essentials" from gyan.dev (SHA-256 checked; `vendor/ffmpeg/README.txt` says
     how to get it). `package.json` now copies it (and its LICENSE) into `resources/ffmpeg`; before, `npm run dist`
     didn't ship it at all. Checked: the `npm run pack` app with no ffmpeg on PATH found the bundled one, probed x264,
     x265, NVENC H.264 and HEVC, exported with clip audio (still 0.00 ms lag), cancelled and reopened. x264 output is
     bit-identical to the 2020 build's, and the test export ran in 30.7 s instead of 36.9 s. The build has AV1 NVENC,
     but RTX 20xx can't use it and it isn't offered. Not checked: the NSIS installer itself, or another PC.
5. [x] **Timeline waveform shows the mastered audio** once a master is ready, with a toggle back to the original.
   - Done 2026-11-28: the waveform shows the version you hear (the master once it's ready, drawn in green), and a
     Mastered/Original pill on the song clip switches back; it's the same switch as the Audio panel's A/B, so what's
     drawn and what plays always agree. Peaks are cached per buffer. Checked in the browser with a 20 s piece of your
     song: no pill before mastering; after it, the waveform redraws from the master (taller, it's louder); a click on
     the pill goes back to the original.
6. [x] **Files over 2 GB.** `ClipDecoder` loads the whole file into memory and gives up above 2 GB, falling back to
   seeking. Stream the media data with HTTP range requests instead: `media://` already supports ranges.
   - Done 2026-11-28 for every MP4/MOV: `ClipDecoder` walks the top-level boxes and reads only ftyp + moov with range
     requests (moov handed to mp4box right after ftyp, so it parses when it sits after the media data), then fetches
     sample data in 8 MB windows as it decodes. A server without ranges or a fragmented MP4 falls back to the old
     whole-file read (up to 2 GB). Checked: a 4.33 GB MP4 (64-bit mdat size, co64 offsets, moov at the end) made from
     your clip decodes in order 2¼ hours in, bit-identical to the seeking path, 4.4 s vs 44.8 s. On the 7-clip
     lossless test (every rotation, HEVC 60 fps, faststart MP4, MOV) the new reader matches the old one in 1889 of 1890
     frames; the other differs by ≤2 levels in 7 pixels, the same way on every run (not a data error, which would
     corrupt far more; likely the hardware decoder's output path). Also found and fixed while testing: feeding the
     decoder from a promise that woke its own wait loop spun in microtasks and stalled the decoder at a clip's end.

## P2: timeline comfort (confirmed, in progress)

- [x] **Timeline alignment bug.** The playhead at 0:00 sat 16 px left of the "0:00" tick and the first clip, because
  `.timeline-content` had `padding-left: 16px` on top of the code's own 16 px origin, which only in-flow tracks got.
  - Done 2026-11-28: the padding is gone and one mapping (`src/ui/timelineScale.ts`: `timeToX`/`xToTime`, pointer to
    content x, zoom anchoring) is used by the ruler, every track, the playhead, seams, drop markers, scrubbing, zoom and
    auto-scroll; unit-tested. Ctrl+wheel zoom now applies its anchor after the new width renders (it used to be lost
    in a requestAnimationFrame), and the zoom buttons keep the playhead in place. Checked in the browser with your
    MARLOWE media by measuring `getBoundingClientRect`: at 12, 40 and 150 px/s and scrolled 300 px, the playhead at
    0:00, the 0:00 tick and label, the first clip, the first lyric and the song all start at the same pixel, and the
    playhead seeked to the second clip's start sits on its edge. Clicking 8 ruler labels at three zooms seeked to
    exactly their times; Ctrl+wheel keeps the time under the pointer within 1 px. UI only, so no export check.
- [x] **Snapping** (playhead, cuts, clip edges, lyric line starts) for clip drags, trims, the playhead and drops; a
  snap line; Alt drags without snapping.
  - Done 2026-11-28 (`src/project/snap.ts`, 8 px at any zoom). A trimmed edge snaps to the playhead, lyric line
    starts, the song's end and the cuts before the clip (later cuts slide with the trim); scrubbing snaps the playhead
    to cuts, lyric starts and the song's end; a moved or dropped clip can only land on a cut, so the snap line sits on
    its drop marker. A yellow line runs through every track at the snap; Alt turns it off. The trim preview now
    applies the store's limits (a video can't stretch past its source) and slides the later clips along, so what you
    see while dragging is what you get on release. Also fixed: an edit made within a second of an undo merged into
    the wrong undo step (unit-tested). Checked in the browser on your media by driving pointer events and reading the
    store and element positions: right edge to 3.12 s with the playhead at 3.0 → 3.000 s (line at 3.0); with Alt →
    3.12 s, no line; to 5.5 s → the lyric start 5.6 s; second clip's left edge → 5.6 s (in-point 0.6 s); last clip
    to the playhead at 21 s; scrub at 14.85 s → the 15 s cut (Alt: 14.85); a 10 s video can't be stretched; each
    undone cleanly. UI only (same store actions as before), so no export check.
- [x] **Copy/paste clips:** Ctrl+C / Ctrl+V at the playhead, Ctrl+D duplicates; keeps effects, framing, volume and
  transition.
  - Done 2026-11-28. A paste lands on the cut under the playhead (within half a frame), otherwise right after the clip
    the playhead is in, so nothing gets split; the playhead moves to the pasted clips and they're selected. Ctrl+D
    puts the copy right after the original. Copies get new ids (their effects too) and keep the trim, effects,
    framing and motion, volume/mute and transition; one undo step each. Ctrl+C leaves selected page text alone.
    Checked: unit tests (paste position, deep copy, undo, missing media); in the browser on your media through the
    real key events (paste inside the photo → after it, playhead to 5 s; Ctrl+D; two undos back to the start; editing
    a pasted effect leaves the original's alone). Export: self-test `"copies":true` (README) duplicates the first two
    clips, exported lossless at 1080p30: the video copy's frames are bit-identical to the original's (276/276
    framemd5); the photo copy is 48–81 dB PSNR from the original, because its vignette is audio-reactive and different
    music plays under it.
- [x] **Select several clips** (Ctrl/Shift+click, a box on the video track); delete, move or copy them together.
  - Done 2026-11-28. Ctrl+click toggles a clip, Shift+click selects the range from the last-clicked clip, Ctrl+A
    selects all, Esc clears. A box dragged from any empty spot (below the tracks, the video track past the last clip,
    gaps in the lyric row) selects every clip under its span once it reaches the video track; Ctrl/Shift adds. Grabbing
    a selected clip drags the whole selection (they land together, in order); a plain click on it selects just it.
    Delete, Ctrl+C/V and Ctrl+D act on the selection, each one undo step; the toolbar shows "N clips selected". The
    properties panel shows the last-clicked clip. Undo drops removed clips from the selection.
    Checked: unit tests (toggle, range, group delete/move/undo, no-op move); in the browser on 5 clips of your media
    via pointer and key events: Ctrl+click on/off, Shift range, group drag to the end, undo, collapse on click, Delete
    3 clips and undo, copy 2 and paste, four box drags (two clips, nothing when the box misses the video track, from
    the empty track end, Shift adds), click-to-clear. Export: not run separately; group edits produce the same plain
    clip list that single moves/deletes and the copies self-test already export.
- [x] **Clip sound on/off where you can find it** (asked 2026-11-28: muting existed only under Properties > Clip).
  - Done 2026-11-28: a speaker button on every video clip in the timeline (red when off; on a multi-selection it
    switches them all), the M key for the selected clips, one undo step each; Properties keeps its switch. Checked
    in the browser (button, undo, M on two clips and back) and in a lossless export with every clip muted and the
    balance at clip-sound-only: the audio is digital silence (-91 dB; -0.1 dB unmuted).
- [x] **Crossfades flashed black and stuttered** (reported 2026-11-28).
  - Causes, all in how clips are shown during a transition: the preview drew a clip black whenever its `<video>`
    wasn't ready, which happened at every transition (the incoming clip's video was only created when the transition
    began, and the outgoing one was seeked to hold its last frame); and each side froze for half the transition (the
    incoming clip on its first frame, the outgoing on its last) because transitions are centred on the cut.
  - Fixed: the preview keeps a clip's last frame instead of black while its video seeks or loads, and loads and
    parks the next clips' videos 3 s ahead. In a transition each side now plays on: footage beyond the trim points
    where the file has it, or, for an untrimmed clip, slow motion across the transition (`sourceTimeAt`, unit-tested
    to be continuous and never step backwards); preview and export both use it, and export's decoder reads that
    extra footage. Tried and dropped: mixing in linear light (it brightened the middle of the fade by ~4 levels).
  - Checked: preview in the browser, driving the compositor in play mode across a video→video and a video→photo
    crossfade: 10+ black frames at each before, none after. Export (lossless, same project before and after, by
    comparing consecutive frames in a centre crop, which only the incoming clip covers, and a corner crop, which only
    the outgoing one covers, through a circle wipe): before, the incoming side was frozen for 6 frames and the outgoing
    for 5; after, both keep moving. The export never went black even before (lowest 79 vs 80 average luma), so the
    flash was the preview's. Not checked: watching playback at full frame rate (the browser pane was hidden).
- [x] **Transitions at the start and end of the video** (from black into the first clip, from the last clip to black).
  - Done 2026-11-28: project-level `intro`/`outro` (any of the 14 transitions, kept at the video's start and end when
    clips move; never longer than the first/last clip leaves room for). Set them from the new buttons at either end of
    the video track (click, then pick a tile, or drag a tile onto them; right-click removes), the first/last clip's
    Properties, or the Transitions panel's "Fade in at start and out at end". Checked: unit tests; in the browser the
    preview ramps 0→65 over the first second and 76→0 over the last; self-test `"edges":true` exported lossless:
    luma rises from black (16) to full over exactly 30 frames at 30 fps and falls back over the last 30.
- [ ] **Ripple-delete options:** close the gap (today's magnetic behaviour) vs. leave a gap or black hold.
- [x] **Filmstrip thumbnails** on video clips that follow trims; scrolling and zooming stay smooth.
  - Before: `ClipStrip` repeated the asset's single import thumbnail along every clip.
  - Done 2026-11-28 (`src/render/filmstrip.ts`). Each video file gets small frames on a time grid (every 0.25 s, or
    300 frames at most for long files), grabbed in the background with a hidden `<video>` (so rotation and codecs
    match the preview), one file at a time, coarse-to-fine so the whole clip shows something after a few seeks.
    Each clip draws its tiles (anchored to the clip's start, each showing the source frame under its middle, from the
    in-point) into one canvas covering only the on-screen part, redrawn on scroll without re-rendering React; the
    import thumbnail stands in until frames arrive. Extraction pauses while an export runs. The ruler now only builds
    ticks for the screen around the view (it built one element per tick across the whole song: 1,229 at 160 px/s).
    Checked: unit tests (frame order, grid step, nearest frame); in the browser on your clips: 41 frames per 10 s
    clip; after a 2-tile left trim, each tile is pixel-identical to the tile two to its right before the trim, and
    back after undo; with 21 clips, every on-screen strip covers its visible part at 5 zoom/scroll combinations; a
    scroll redraw of all strips takes 0.6–6.5 ms; a zoom step went from 40–90 ms to 24–28 ms (hidden pane, so timer
    figures are rough; I couldn't watch real frame rates there). The ruler covers the view at 6 zoom/scroll
    combinations and clicked labels seek to their times. Export: the lossless self-test's video frames are identical
    to the run before this change (photo frames differ as in P3), and the export took 12.9 s with extraction paused vs
    19.0 s with the strips decoding alongside it.

## P2: editor features (candidates: confirm with the user first)

Natural next steps for a Clipchamp-style editor. The user hasn't asked for these, so confirm which ones they want before
building.

- **Song placement:** set the song's start offset and trim it, with fade in/out (and matching fades in the export).
- **Clip speed:** slow motion or speed-up per clip. WebCodecs decoding makes this exact in export.
- **Text and titles:** a title card or caption track separate from the lyrics.
- **Autosave and crash recovery,** plus an "Open recent" list in the File menu.
- **Export presets** (e.g. YouTube 1080p60, Shorts or Reels 9:16, archive master in x265 10-bit), plus a "remember
  my last settings" option.
- **Smoother playback with WebCodecs:** reuse `ClipDecoder` for preview playback and scrubbing, for frame-accurate,
  stutter-free playback with many clips. Needs a seek-and-decode-ahead cache.

## P3: performance and polish

- **Faster frame hand-off to ffmpeg.** Sending a frame costs about 7 ms on the page's main thread, through IPC copies.
  Use a MessagePort, or a utility process that owns ffmpeg. This only pays off for NVENC above about 60 fps; x264 is
  the limit otherwise.
- **Photos aren't bit-exact between runs:** with `"quality":"lossless"`, two exports of the same project with a large
  photo (5504×3072 JPEG) differ by ±1–2 code levels in a few to a few hundred pixels on some frames; video-only
  projects are identical. Decoding the photo as an ImageBitmap didn't change it. Likely GPU-side; harmless to the eye.
- **VP9 upload rounding:** WebCodecs VP9 frames can differ by about one level between runs (H.264 is exact). Look at
  converting NV12 in our own shader if exact repeatability ever matters.
- **4K export check:** run the self-test at `res: "2160"` with x265 10-bit, and check memory use (the send queue is
  budgeted at 96 MB).
- **Housekeeping:**
  - Set a Content-Security-Policy (silences Electron's dev warning).
  - Split the 1 MB main bundle (lazy-load the mastering, lyric-style and export panels).
  - Move `startExport` out of `ExportPanel.tsx` so React Fast Refresh keeps working.
  - Normalise line endings (`.gitattributes`).
