import { ensureCanvasFont } from '../fonts/googleFonts';
import { exportAudioBuffer } from '../mastering/controller';
import { encodeWav } from '../mastering/wav';
import { player } from '../player/player';
import { assetFiles } from '../project/media';
import { projectDuration } from '../project/timeline';
import type { Project } from '../project/types';
import { desktop, type ExportQuality } from '../platform/desktop';
import { Compositor } from '../render/Compositor';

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

    const audio = await songForExport(project);
    const features = audio ? await player.featuresFor(audio) : undefined;
    const audioWav = audio ? await encodeWav(audio, { bitDepth: 24 }) : undefined;
    if (signal.aborted) return null;

    await desktop.export.start({ ...settings, duration: totalFrames / settings.fps, audioWav });
    started = true;
    const extras = { features, lyrics: project.lyrics, lyricStyle: project.lyricStyle };
    const pixels = new Uint8Array(settings.width * settings.height * 4);
    const t0 = performance.now();
    let lastPreview = 0;

    for (let frame = 0; frame < totalFrames; frame++) {
      if (signal.aborted) { await desktop.export.cancel(); return null; }
      const time = frame / settings.fps;
      await compositor.prepare(time);
      compositor.render(time, false, extras);
      compositor.pipeline.readFrame(pixels);
      const now = performance.now();
      let preview: string | undefined;
      if (now - lastPreview > 1000) {
        previewCanvas.getContext('2d')!.drawImage(canvas, 0, 0, previewCanvas.width, previewCanvas.height);
        preview = previewCanvas.toDataURL('image/jpeg', 0.7);
        lastPreview = now;
      }
      await desktop.export.frame(pixels);
      const speed = (frame + 1) / ((now - t0) / 1000);
      onProgress({ frame: frame + 1, totalFrames, speed, remaining: (totalFrames - frame - 1) / Math.max(0.01, speed), preview });
    }
    started = false;
    return await desktop.export.finish();
  } catch (error) {
    if (started) await desktop.export.cancel().catch(() => undefined);
    throw error;
  } finally {
    compositor.dispose();
  }
}
