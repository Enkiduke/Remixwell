import { clipAudioPlan, mixGains, type ClipAudioSegment } from '../audio/clipAudio';
import { desktop, mediaUrl } from '../platform/desktop';
import { projectDuration } from '../project/timeline';
import type { MediaAsset, Project } from '../project/types';

const DEFAULT_RATE = 48000;

/** A clip's sound, decoded at `sampleRate`: through ffmpeg in the desktop app, else by the browser. Null if none. */
async function decodeClipAudio(asset: MediaAsset, sampleRate: number): Promise<AudioBuffer | null> {
  const context = new OfflineAudioContext(2, 1, sampleRate);
  if (asset.path && desktop) {
    const wav = await desktop.export.extractAudio(asset.path, sampleRate);
    if (!wav) return null;
    return context.decodeAudioData(await (await fetch(mediaUrl(wav))).arrayBuffer());
  }
  try {
    return await context.decodeAudioData(await (await fetch(asset.url)).arrayBuffer());
  } catch {
    return null;
  }
}

/** Places one clip's sound with its envelope (the same points the preview follows). */
function scheduleSegment(context: OfflineAudioContext, buffer: AudioBuffer, segment: ClipAudioSegment, bus: AudioNode) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  const gain = context.createGain();
  const [first, ...rest] = segment.envelope;
  gain.gain.setValueAtTime(first[1], first[0]);
  for (const [time, value] of rest) gain.gain.linearRampToValueAtTime(value, time);
  source.connect(gain).connect(bus);
  source.start(segment.start, segment.sourceStart, segment.end - segment.start);
}

/**
 * The export's soundtrack: the song (mastered when a master is ready) at the project's song level, plus every clip's
 * own sound, rendered offline exactly as the preview mixes it live. With no clip audio and the song at full level the
 * song is returned untouched, so a song-only export is bit-for-bit what it was before clip audio existed.
 * Peaks the mix pushes past full scale are clipped by the WAV encoder, as the preview's output would clip them.
 */
export async function mixForExport(project: Project, song: AudioBuffer | null, onLog: (message: string) => void = () => undefined): Promise<AudioBuffer | null> {
  const gains = mixGains(project.audioBalance);
  const songGain = song ? gains.song * (project.audio?.volume ?? 1) : 0;
  const plan = gains.clips > 0 ? clipAudioPlan(project) : [];
  const offset = project.audio?.offset ?? 0;
  if (plan.length === 0 && (!song || (songGain === 1 && offset === 0))) return song;

  const sampleRate = song?.sampleRate ?? DEFAULT_RATE;
  const decoded = new Map<string, Promise<AudioBuffer | null>>();
  const buffers = await Promise.all(plan.map((segment) => {
    if (!decoded.has(segment.assetId)) {
      const asset = project.assets.find((a) => a.id === segment.assetId)!;
      decoded.set(segment.assetId, decodeClipAudio(asset, sampleRate).catch(() => null));
    }
    return decoded.get(segment.assetId)!;
  }));
  const audible = plan.filter((_, i) => buffers[i]);
  if (audible.length === 0 && (!song || (songGain === 1 && offset === 0))) return song;

  const length = Math.max(1, Math.ceil(projectDuration(project) * sampleRate));
  const context = new OfflineAudioContext(2, length, sampleRate);
  if (song && songGain > 0) {
    const source = context.createBufferSource();
    source.buffer = song;
    const gain = context.createGain();
    gain.gain.value = songGain;
    source.connect(gain).connect(context.destination);
    source.start(Math.max(0, offset), Math.max(0, -offset));
  }
  const bus = context.createGain();
  bus.gain.value = gains.clips;
  bus.connect(context.destination);
  plan.forEach((segment, i) => { if (buffers[i]) scheduleSegment(context, buffers[i]!, segment, bus); });
  onLog(`clip audio: ${audible.length} of ${plan.length} clips mixed (song ×${songGain.toFixed(2)}, clips ×${gains.clips.toFixed(2)})`);
  return context.startRendering();
}
