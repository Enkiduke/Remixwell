import { EFFECTS } from '../effects/registry';
import { makeEffect } from '../effects/stack';
import { EMPTY_AUDIO_FEATURE } from '../audio/SceneAudioAnalysis';
import { DEFAULT_TRANSFORM } from '../project/types';
import { GpuPipeline } from './gpu/GpuPipeline';

const W = 240;
const H = 150;

/** A small built-in landscape so effect previews have something to show before any media is imported. */
function sampleScene(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, c.height);
  sky.addColorStop(0, '#24305e');
  sky.addColorStop(0.55, '#f47c5b');
  sky.addColorStop(1, '#f9c784');
  g.fillStyle = sky;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff2c8';
  g.beginPath(); g.arc(c.width * 0.68, c.height * 0.56, 34, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#3b2348';
  g.beginPath(); g.moveTo(0, c.height * 0.72);
  for (let x = 0; x <= c.width; x += 20) g.lineTo(x, c.height * (0.7 + 0.06 * Math.sin(x / 47) + 0.03 * Math.sin(x / 13)));
  g.lineTo(c.width, c.height); g.lineTo(0, c.height); g.fill();
  g.fillStyle = '#1b1228';
  g.beginPath(); g.moveTo(0, c.height * 0.85);
  for (let x = 0; x <= c.width; x += 16) g.lineTo(x, c.height * (0.84 + 0.04 * Math.sin(x / 31 + 2)));
  g.lineTo(c.width, c.height); g.lineTo(0, c.height); g.fill();
  return c;
}

let pipeline: GpuPipeline | null | undefined;
const cache = new Map<string, Map<string, string>>();

/**
 * Renders every effect at its default settings over `source` (or the sample scene) and returns data URLs keyed by
 * effect id. Results are cached per source key; work yields between effects so the UI stays responsive.
 */
export async function effectThumbnails(sourceKey: string, source: CanvasImageSource | null, onProgress: (map: Map<string, string>) => void) {
  const hit = cache.get(sourceKey);
  if (hit && hit.size === EFFECTS.length) { onProgress(hit); return; }
  if (pipeline === undefined) pipeline = GpuPipeline.create();
  if (!pipeline) return;
  pipeline.resize(W, H);
  const media = (source ?? sampleScene()) as HTMLCanvasElement;
  const out = new Map<string, string>();
  cache.set(sourceKey, out);
  const copy = document.createElement('canvas');
  copy.width = W;
  copy.height = H;
  const ctx = copy.getContext('2d')!;
  for (const def of EFFECTS) {
    pipeline.renderClip(0, {
      media, mediaStamp: 0, transform: DEFAULT_TRANSFORM, effects: [makeEffect(def.id, {}, 'thumb')],
      clipTime: 2.2, clipDuration: 5, audio: EMPTY_AUDIO_FEATURE, seed: 7,
    });
    pipeline.output('slot0');
    ctx.drawImage(pipeline.canvas, 0, 0);
    out.set(def.id, copy.toDataURL('image/jpeg', 0.8));
    onProgress(new Map(out));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
