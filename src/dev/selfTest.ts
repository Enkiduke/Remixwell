// Dev-only end-to-end check, run by `REMIXWELL_SELFTEST=<output.mp4> electron .`: builds a small project from generated
// media, masters the song, exports it through the real export path, saves the project next to it, then quits.
import { renderMaster, useMastering } from '../mastering/controller';
import { desktop } from '../platform/desktop';
import { serializeProject } from '../project/file';
import { useEditor } from '../project/store';
import { importAndAdd } from '../ui/SidePanel';
import { startExport } from '../ui/ExportPanel';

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

export async function runSelfTest(outputPath: string) {
  const fail = async (message: string) => { log(`FAIL ${message}`); await desktop?.quit(); };
  try {
    log('building media');
    const assets = await importAndAdd([await makePhoto(), await makeVideo(), makeSong(9)]);
    const [photo, video, song] = assets;
    const s = useEditor.getState();
    s.rename('Self test');
    s.addToTimeline(photo.id); s.addToTimeline(video.id); s.addToTimeline(photo.id); s.addToTimeline(song.id);
    let clips = useEditor.getState().project.clips;
    s.updateClip(clips[0].id, { duration: 3, transform: { ...clips[0].transform, motion: 'zoomIn' } });
    s.setTransition(clips[1].id, { type: 'crossfade', duration: 0.8 });
    s.setTransition(clips[2].id, { type: 'circle', duration: 0.8 });
    s.addEffect(clips[0].id, 'vignette');
    clips = useEditor.getState().project.clips;
    s.setLyrics({ lines: [
      { id: 0, startTime: 0.3, endTime: 2.8, text: 'Morning light across the floor' },
      { id: 1, startTime: 2.8, endTime: 5.5, text: 'Missing you out loud' },
      { id: 2, startTime: 5.5, endTime: 8.5, text: 'Every quiet room is crowded now' },
    ] });
    log(`project: ${clips.length} clips, ${clips.map((c) => c.duration.toFixed(2)).join('+')}s`);

    // Wait until the song is loaded and measured, then master it.
    for (let i = 0; i < 150 && useMastering.getState().analysis.inputLufs === null; i++) await new Promise((r) => setTimeout(r, 100));
    await renderMaster();
    const m = useMastering.getState();
    log(`master: ${m.renderState.status} in ${m.analysis.inputLufs?.toFixed(1)} → out ${m.analysis.outputLufs?.toFixed(1)} LUFS`);

    const t0 = performance.now();
    let lastPct = -1;
    const unsub = setInterval(() => {
      const el = document.querySelector('.export-run .row span');
      const pct = el ? Number.parseInt(el.textContent ?? '0', 10) : 0;
      if (pct >= lastPct + 25) { lastPct = pct; log(`export ${pct}%`); }
    }, 500);
    useEditor.getState().setPanel('export');
    const result = await startExport({ res: '1080', fps: 30, encoder: 'x264', quality: 'high' }, outputPath);
    clearInterval(unsub);
    if (!result) return fail('export returned nothing');
    log(`export ok: ${result.size} bytes in ${((performance.now() - t0) / 1000).toFixed(1)}s → ${result.outputPath}`);

    const saved = await desktop!.project.save({ json: serializeProject(useEditor.getState().project), filePath: outputPath.replace(/\.mp4$/i, '.remixwell'), name: 'Self test' });
    log(`project saved: ${saved}`);
    log('DONE');
    await desktop!.quit();
  } catch (error) {
    await fail((error as Error).stack ?? String(error));
  }
}
