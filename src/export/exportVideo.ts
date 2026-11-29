import { ensureCanvasFont } from '../fonts/googleFonts';
import { exportAudioBuffer } from '../mastering/controller';
import { encodeWav } from '../mastering/wav';
import { mixForExport } from './exportAudio';
import { player } from '../player/player';
import { assetFiles } from '../project/media';
import { projectDuration } from '../project/timeline';
import type { Project } from '../project/types';
import { desktop, type ExportQuality } from '../platform/desktop';
import { Compositor } from '../render/Compositor';
import type { PendingRead } from '../render/gpu/GpuPipeline';

/** Dev switches (the self-test compares the decode paths). */
export const exportDebug = { sequentialDecode: true };

/** Frames rendered ahead of the one being read back. */
const IN_FLIGHT = 3;
/** Memory allowed for frames handed to ffmpeg but not yet taken by it (a queue keeps the encoder fed). */
const SEND_BUDGET_BYTES = 96 * 1024 ** 2;
const TEN_BIT_ENCODERS = new Set(['x265', 'nvenc_hevc']);

/**
 * The mix to export: the master when one is ready, else the original. If the player hasn't finished loading the song
 * (or holds a different one), it is decoded here, so an export never silently drops the audio.
 */
async function songForExport(project: Project): Promise<AudioBuffer | null> {
  if (!project.audio) return null;
  const asset = project.assets.find((a) => a.id === project.audio!.assetId);
  const ready = exportAudioBuffer();
  if (ready && asset && Math.abs(ready.duration - asset.duration) < 0.5) return ready;
  const file = asset ? assetFiles.get(asset.id) : undefined;
  if (!file) throw new Error('The song could not be found for export.');
  const context = new AudioContext();
  try {
    return await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('The song could not be decoded for export.');
  } finally {
    void context.close();
  }
}

export interface ExportSettings {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  encoder: string;
  quality: ExportQuality;
}

export interface ExportProgress {
  frame: number;
  totalFrames: number;
  /** Frames per second achieved so far. */
  speed: number;
  /** Seconds remaining (estimate). */
  remaining: number;
  /** Small JPEG of the latest frame, refreshed about once a second. */
  preview?: string;
}

/**
 * Renders the project frame by frame at full resolution with the same compositor as the preview, and streams the
 * frames to ffmpeg in the desktop app. The audio is the mastered mix when a master is ready.
 */
export async function exportVideo(project: Project, settings: ExportSettings, onProgress: (p: ExportProgress) => void, signal: AbortSignal) {
  if (!desktop) throw new Error('Exporting needs the Remixwell desktop app.');
  const duration = projectDuration(project);
  if (duration <= 0) throw new Error('Nothing to export yet.');
  const totalFrames = Math.max(1, Math.round(duration * settings.fps));

  const canvas = document.createElement('canvas');
  const compositor = new Compositor(canvas);
  compositor.sequentialDecode = exportDebug.sequentialDecode;
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = 320;
  previewCanvas.height = Math.round((320 * settings.height) / settings.width);
  let started = false;
  try {
    compositor.setProject(project);
    compositor.resize(settings.width, settings.height);
    if (compositor.pipeline.width !== settings.width || compositor.pipeline.height !== settings.height) {
      throw new Error(`This GPU can't render ${settings.width}×${settings.height}.`);
    }
    const style = project.lyricStyle;
    await ensureCanvasFont(style.typography.fontFamily, style.typography.fontWeight);

    const song = await songForExport(project);
    // Audio-reactive effects follow the song, as in the preview; the file gets the full mix with clip audio.
    const features = song ? await player.featuresFor(song) : undefined;
    const mix = await mixForExport(project, song, (message) => console.log(`[export] ${message}`));
    const audioWav = mix ? await encodeWav(mix, { bitDepth: 24 }) : undefined;
    if (signal.aborted) return null;

    // 10-bit encoders get a 10-bit frame straight from the float pipeline; the rest get 8-bit. Both dithered.
    const bits: 8 | 10 = TEN_BIT_ENCODERS.has(settings.encoder) ? 10 : 8;
    const pipeline = compositor.pipeline;
    await desktop.export.start({ ...settings, duration: totalFrames / settings.fps, audioWav, pixelFormat: bits === 10 ? 'yuv420p10le' : 'yuv420p' });
    started = true;
    const extras = { features, lyrics: project.lyrics, lyricStyle: project.lyricStyle };
    // One staging buffer is enough: the frame is copied out by the IPC call before it returns its promise.
    const frameBytes = new Uint8Array(pipeline.frameBytes(bits));
    const maxSends = Math.max(2, Math.min(16, Math.floor(SEND_BUDGET_BYTES / frameBytes.length)));
    const t0 = performance.now();
    let lastPreview = 0;
    const timing = { prepare: 0, render: 0, read: 0, send: 0, wait: 0 };
    let mark = performance.now();
    const lap = (key: keyof typeof timing) => { const t = performance.now(); timing[key] += t - mark; mark = t; };

    // Frames in flight: the GPU renders ahead while earlier frames are read back and encoded.
    const reads: PendingRead[] = [];
    const sends: Array<Promise<void>> = [];
    let sent = 0;
    const flushOne = async () => {
      await pipeline.finishRead(reads.shift()!, frameBytes);
      lap('read');
      const send = desktop!.export.frame(frameBytes);
      send.catch(() => undefined);
      sends.push(send);
      lap('send');
      if (sends.length > maxSends) await sends.shift();
      lap('wait');
      sent++;
      const now = performance.now();
      const speed = sent / ((now - t0) / 1000);
      onProgress({ frame: sent, totalFrames, speed, remaining: (totalFrames - sent) / Math.max(0.01, speed) });
    };

    for (let frame = 0; frame < totalFrames; frame++) {
      if (signal.aborted) { await desktop.export.cancel(); return null; }
      const time = frame / settings.fps;
      mark = performance.now();
      await compositor.prepare(time);
      lap('prepare');
      compositor.render(time, false, extras, bits);
      reads.push(pipeline.beginRead());
      if (performance.now() - lastPreview > 1000) {
        // About once a second, also draw the frame to the canvas for the progress thumbnail.
        compositor.render(time, false, extras);
        previewCanvas.getContext('2d')!.drawImage(canvas, 0, 0, previewCanvas.width, previewCanvas.height);
        const preview = previewCanvas.toDataURL('image/jpeg', 0.7);
        lastPreview = performance.now();
        const speed = sent / Math.max(0.001, (lastPreview - t0) / 1000);
        onProgress({ frame: sent, totalFrames, speed, remaining: (totalFrames - sent) / Math.max(0.01, speed), preview });
      }
      lap('render');
      if (reads.length >= IN_FLIGHT) await flushOne();
    }
    while (reads.length) await flushOne();
    await Promise.all(sends);
    const tFinish = performance.now();
    started = false;
    const result = await desktop.export.finish();
    const per = (ms: number) => (ms / totalFrames).toFixed(2);
    console.log(`[export] ${totalFrames} frames ${settings.width}x${settings.height}@${settings.fps} ${settings.encoder}/${settings.quality}: `
      + `prepare ${per(timing.prepare)} render ${per(timing.render)} read ${per(timing.read)} send ${per(timing.send)} wait ${per(timing.wait)} ms/frame, `
      + `finish ${((performance.now() - tFinish) / 1000).toFixed(1)}s, total ${((performance.now() - t0) / 1000).toFixed(1)}s`);
    return result;
  } catch (error) {
    if (started) await desktop.export.cancel().catch(() => undefined);
    throw error;
  } finally {
    compositor.dispose();
  }
}
