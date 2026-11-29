// Dev-only end-to-end check, run by `REMIXWELL_SELFTEST=<output.mp4> electron .`: builds a small project from generated
// media, masters the song, exports it through the real export path, saves the project next to it, then quits.
import { renderMaster, useMastering } from '../mastering/controller';
import { desktop, mediaUrl, type ExportQuality } from '../platform/desktop';
import { openProjectFromJson, relinkAsset, serializeProject } from '../project/file';
import { player } from '../player/player';
import { useExport } from '../ui/ExportPanel';
import { importFiles } from '../project/media';
import { useEditor } from '../project/store';
import type { MediaAsset } from '../project/types';
import { importAndAdd } from '../ui/SidePanel';
import { startExport } from '../ui/ExportPanel';
import { exportDebug } from '../export/exportVideo';

const log = (message: string) => console.log(`[selftest] ${message}`);

async function makePhoto(): Promise<File> {
  const c = document.createElement('canvas');
  c.width = 1600; c.height = 1000;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 1000);
  sky.addColorStop(0, '#1d2b64'); sky.addColorStop(0.6, '#f8a07a'); sky.addColorStop(1, '#3a2140');
  g.fillStyle = sky; g.fillRect(0, 0, 1600, 1000);
  g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(1100, 560, 90, 0, 7); g.fill();
  const blob = await new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b!), 'image/jpeg', 0.92));
  return new File([blob], 'selftest-photo.jpg', { type: 'image/jpeg' });
}

async function makeVideo(): Promise<File> {
  const c = document.createElement('canvas');
  c.width = 1280; c.height = 720;
  const g = c.getContext('2d')!;
  const recorder = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp9' });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const t0 = performance.now();
  const timer = setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    g.fillStyle = `hsl(${200 + t * 40},60%,30%)`; g.fillRect(0, 0, 1280, 720);
    for (let i = 0; i < 8; i++) { g.fillStyle = `hsl(${i * 45 + t * 90},80%,60%)`; g.beginPath(); g.arc(640 + Math.cos(t * 2 + i) * 300, 360 + Math.sin(t * 3 + i) * 200, 50, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; g.font = 'bold 64px sans-serif'; g.fillText(`${t.toFixed(2)}s`, 40, 90);
  }, 1000 / 30);
  recorder.start();
  await new Promise((r) => setTimeout(r, 3200));
  recorder.stop();
  await new Promise((r) => { recorder.onstop = r; });
  clearInterval(timer);
  return new File(chunks, 'selftest-orbs.webm', { type: 'video/webm' });
}

function makeSong(seconds: number): File {
  const sr = 44100, n = sr * seconds;
  const buf = new ArrayBuffer(44 + n * 4), dv = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((ch, i) => dv.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    const t = i / sr; const beat = Math.exp(-(t % 0.5) * 14);
    const s = 0.08 * Math.sin(2 * Math.PI * 220 * t) + beat * 0.4 * Math.sin(2 * Math.PI * 55 * t);
    const v = Math.max(-1, Math.min(1, s * 0.5)) * 32767;
    dv.setInt16(44 + i * 4, v, true); dv.setInt16(46 + i * 4, v, true);
  }
  return new File([buf], 'selftest-song.wav', { type: 'audio/wav' });
}

export interface SelfTestOptions {
  /**
   * Files on disk to use instead of generated media, so runs are repeatable and comparable. Either the fixed set, or
   * `files`: any photos and video clips (placed on the timeline in order) plus one song.
   */
  media?: { photo: string; clip: string; webm: string; song: string } | { files: string[] };
  res?: '720' | '1080' | '1440' | '2160';
  fps?: number;
  encoder?: string;
  quality?: ExportQuality;
  /** Force the old <video>-seeking path, for comparison. */
  seek?: boolean;
  /** Song vs clip audio (-1 song only … 1 clip audio only). */
  audioBalance?: number;
  /**
   * Relink check instead of building a project: open `project` (whose media folder has been moved), expect every
   * file missing, "Locate…" one of them at `locate`, expect everything relinked, then master and export it as usual.
   */
  relink?: { project: string; locate: string };
  /** With `media.files`: every video clip uses `length` seconds from `in` (e.g. a few seconds deep into a huge file). */
  trim?: { in: number; length: number };
  /** Also cancel a second export part-way (its file must be gone) and reopen the saved project (all media relinked). */
  checks?: boolean;
  /** With `media.files`: second clip at 50% volume, third trimmed 1.5 s at the start, fourth split at 2 s (clip audio check). */
  edits?: boolean;
  /**
   * Copy check: after the usual setup, duplicate the first two clips (Ctrl+D's store path) so they play again right
   * after themselves, effects, framing and transition included. No lyrics, so the copies' frames can be compared
   * exactly with the originals'.
   */
  copies?: boolean;
  /** Adds a 1 s crossfade from black at the start and to black at the end of the video. */
  edges?: boolean;
  /** Turns off every clip's own sound (with `"audioBalance":1` the export should be silent). */
  muteAll?: boolean;
}

async function importPaths(paths: string[]): Promise<MediaAsset[]> {
  const map = new Map<File, string>();
  const files = await Promise.all(paths.map(async (path) => {
    const name = path.split(/[\\/]/).pop()!;
    // Only the song is read into memory (the audio engine decodes a File); pictures and clips stream from disk by path,
    // as in the app, so huge files work.
    const isAudio = /\.(wav|mp3|flac|ogg|m4a|aac|opus)$/i.test(name);
    const blob = isAudio ? await (await fetch(mediaUrl(path))).blob() : new Blob([]);
    const file = new File([blob], name, { type: blob.type });
    map.set(file, path);
    return file;
  }));
  const { assets, errors } = await importFiles(files, map);
  if (errors.length) throw new Error(errors.join('; '));
  useEditor.getState().addAssets(assets);
  return assets;
}

export async function runSelfTest(outputPath: string, options: SelfTestOptions = {}) {
  const fail = async (message: string) => { log(`FAIL ${message}`); await desktop?.quit(); };
  try {
    const probe = await desktop!.export.probe();
    log(`ffmpeg: ${probe.ffmpeg} (${probe.version}); encoders: ${probe.encoders.map((e) => e.id).join(', ')}`);
    const s = useEditor.getState();
    if (options.relink) {
      const { json, filePath } = await desktop!.project.read(options.relink.project);
      const missing = await openProjectFromJson(json, filePath);
      const total = useEditor.getState().project.assets.length;
      log(`relink check: opened with ${missing.length}/${total} missing`);
      const name = options.relink.locate.split(/[\\/]/).pop();
      const first = useEditor.getState().project.assets.find((a) => a.missing && a.path?.split(/[\\/]/).pop() === name);
      if (!first) return fail(`no missing asset named ${name}`);
      const relinked = await relinkAsset(first.id, options.relink.locate);
      const still = useEditor.getState().project.assets.filter((a) => a.missing).map((a) => a.name);
      log(`relink check: located ${name}, relinked ${relinked.length} (${relinked.join(', ')}), still missing [${still.join(', ')}]`);
      if (missing.length !== total || still.length) return fail('relink did not restore every file');
      const song = useEditor.getState().project.assets.find((a) => a.id === useEditor.getState().project.audio?.assetId);
      for (let i = 0; i < 300 && song && Math.abs(player.audio.duration - song.duration) > 0.5; i++) await new Promise((r) => setTimeout(r, 100));
      log(`relink check: song loaded ${player.audio.duration.toFixed(2)}s`);
    } else {
      log('building media');
      s.rename('Self test');
      if (options.media && 'files' in options.media) {
        // Real media: every photo and clip in order, the audio file as the song.
        const assets = await importPaths(options.media.files);
        for (const a of assets) log(`imported ${a.kind} ${a.name}: ${a.width}x${a.height}${a.duration ? `, ${a.duration.toFixed(2)}s` : ''}`);
        for (const a of assets) if (a.kind !== 'audio') s.addToTimeline(a.id);
        const song = assets.find((a) => a.kind === 'audio');
        if (song) s.addToTimeline(song.id);
        if (options.trim) {
          for (const c of useEditor.getState().project.clips) {
            if (useEditor.getState().project.assets.find((a) => a.id === c.assetId)?.kind === 'video') s.updateClip(c.id, { inPoint: options.trim.in, duration: options.trim.length });
          }
        }
        if (options.edits) {
          const cs = useEditor.getState().project.clips;
          if (cs[1]) s.updateClip(cs[1].id, { volume: 0.5 });
          if (cs[2]) s.trimClipStart(cs[2].id, 1.5);
          if (cs[3]) s.splitClip(cs[3].id, 2);
        }
      } else if (options.media) {
        // Repeatable run: photo, a real H.264 clip, a WebM clip, photo again.
        const { photo, clip, webm, song } = options.media;
        const [p, c, w, a] = await importPaths([photo, clip, webm, song]);
        for (const id of [p.id, c.id, w.id, p.id, a.id]) s.addToTimeline(id);
      } else {
        const [photo, video, song] = await importAndAdd([await makePhoto(), await makeVideo(), makeSong(9)]);
        for (const id of [photo.id, video.id, photo.id, song.id]) s.addToTimeline(id);
      }
      let built = useEditor.getState().project.clips;
      s.updateClip(built[0].id, { duration: 3, transform: { ...built[0].transform, motion: 'zoomIn' } });
      const looks = ['crossfade', 'circle', 'slideLeft', 'dipBlack', 'wipeLeft'] as const;
      for (let i = 1; i < built.length; i++) s.setTransition(built[i].id, { type: looks[(i - 1) % looks.length], duration: 0.8 });
      s.addEffect(built[0].id, 'vignette');
      if (options.copies) {
        built = useEditor.getState().project.clips;
        const ids = useEditor.getState().duplicateClips(built.slice(0, 2).map((c) => c.id));
        log(`copies: duplicated ${ids.length} clips`);
      }

      if (!options.copies) s.setLyrics({ lines: [
        { id: 0, startTime: 0.3, endTime: 2.8, text: 'Morning light across the floor' },
        { id: 1, startTime: 2.8, endTime: 5.5, text: 'Missing you out loud' },
        { id: 2, startTime: 5.5, endTime: 8.5, text: 'Every quiet room is crowded now' },
      ] });
    }
    if (options.edges) {
      s.setEdgeTransition('intro', { type: 'crossfade', duration: 1 });
      s.setEdgeTransition('outro', { type: 'crossfade', duration: 1 });
      log('edges: crossfade from black at the start and to black at the end');
    }
    if (options.muteAll) s.setClipsMuted(useEditor.getState().project.clips.map((c) => c.id), true);
    const clips = useEditor.getState().project.clips;
    if (options.audioBalance !== undefined) s.setAudioBalance(options.audioBalance);
    log(`project: ${clips.length} clips, ${clips.map((c) => c.duration.toFixed(2)).join('+')}s`);
    let at = 0;
    for (const c of clips) {
      const a = useEditor.getState().project.assets.find((x) => x.id === c.assetId)!;
      log(`clip ${a.name} at ${at.toFixed(3)}s, in ${c.inPoint.toFixed(3)}s, length ${c.duration.toFixed(3)}s, volume ${c.muted ? 'muted' : c.volume ?? 1}, transition ${c.transitionIn?.type ?? 'none'} ${c.transitionIn?.duration ?? 0}s`);
      at += c.duration;
    }

    // Wait until the song is loaded and measured, then master it (with a non-default setting the reopen check looks for).
    if (useEditor.getState().project.audio) {
      for (let i = 0; i < 300 && useMastering.getState().analysis.inputLufs === null; i++) await new Promise((r) => setTimeout(r, 100));
      if (options.checks) useMastering.setState((st) => ({ settings: { ...st.settings, strength: 0.73 } }));
      await renderMaster();
      const m = useMastering.getState();
      log(`master: ${m.renderState.status} in ${m.analysis.inputLufs?.toFixed(1)} → out ${m.analysis.outputLufs?.toFixed(1)} LUFS`);
      // Checksums, so two runs can be checked for identical audio (frames depend on it via audio-reactive effects).
      const sum = (data: ArrayLike<number>) => { let h = 0; for (let i = 0; i < data.length; i += 7) h = (h * 31 + Math.round(data[i] * 1e6)) | 0; return h >>> 0; };
      const master = m.masteredBuffer;
      const features = master ? await player.featuresFor(master) : undefined;
      log(`checksums: original ${player.audio.originalAudioBuffer ? sum(player.audio.originalAudioBuffer.getChannelData(0)) : '-'}, master ${master ? sum(master.getChannelData(0)) : '-'}, features ${features ? sum(JSON.stringify(features).split('').map((c) => c.charCodeAt(0))) : '-'}`);
    }

    const t0 = performance.now();
    let lastPct = -1;
    const unsub = setInterval(() => {
      const el = document.querySelector('.export-run .row span');
      const pct = el ? Number.parseInt(el.textContent ?? '0', 10) : 0;
      if (pct >= lastPct + 25) { lastPct = pct; log(`export ${pct}%`); }
    }, 500);
    useEditor.getState().setPanel('export');
    exportDebug.sequentialDecode = !options.seek;
    const result = await startExport({ res: options.res ?? '1080', fps: options.fps ?? 30, encoder: options.encoder ?? 'x264', quality: options.quality ?? 'high' }, outputPath);
    clearInterval(unsub);
    if (!result) return fail('export returned nothing');
    log(`export ok: ${result.size} bytes in ${((performance.now() - t0) / 1000).toFixed(1)}s → ${result.outputPath}`);

    const json = serializeProject(useEditor.getState().project);
    const saved = await desktop!.project.save({ json, filePath: outputPath.replace(/\.mp4$/i, '.remixwell'), name: 'Self test' });
    log(`project saved: ${saved}`);

    if (options.checks) {
      // Cancel part-way: the partial file must be deleted.
      const cancelPath = outputPath.replace(/\.mp4$/i, '-cancelled.mp4');
      const watcher = setInterval(() => {
        const st = useExport.getState().status;
        if (st.kind === 'running' && st.progress && st.progress.frame / st.progress.totalFrames > 0.3) st.controller.abort();
      }, 100);
      const cancelled = await startExport({ res: '1080', fps: 30, encoder: options.encoder ?? 'x264', quality: 'high' }, cancelPath);
      clearInterval(watcher);
      const left = await desktop!.fileExists(cancelPath);
      log(`cancel check: export returned ${cancelled ? 'a file' : 'nothing'}, partial file ${left ? 'STILL THERE' : 'deleted'}`);
      if (cancelled || left) return fail('cancelled export left a file behind');

      // Reopen the saved project: every asset relinks, the mastering settings come back, the song reloads.
      const before = useEditor.getState().project;
      useEditor.getState().loadProject({ ...before, assets: [], clips: [], audio: null }, null);
      useMastering.setState((st) => ({ settings: { ...st.settings, strength: 0.5 } }));
      const missing = await openProjectFromJson(json, saved);
      const after = useEditor.getState().project;
      for (let i = 0; i < 300 && after.audio && Math.abs(player.audio.duration - (after.assets.find((a) => a.id === after.audio!.assetId)?.duration ?? 0)) > 0.5; i++) await new Promise((r) => setTimeout(r, 100));
      const sameClips = JSON.stringify(after.clips) === JSON.stringify(before.clips);
      const strength = useMastering.getState().settings.strength;
      log(`reopen check: ${after.assets.length}/${before.assets.length} assets, missing [${missing.join(', ')}], clips ${sameClips ? 'identical' : 'DIFFERENT'}, `
        + `mastering strength ${strength}, song loaded ${player.audio.duration.toFixed(2)}s`);
      if (missing.length || after.assets.length !== before.assets.length || !sameClips || (before.audio && strength !== 0.73)) return fail('reopened project differs');
    }
    log('DONE');
    await desktop!.quit();
  } catch (error) {
    await fail((error as Error).stack ?? String(error));
  }
}
