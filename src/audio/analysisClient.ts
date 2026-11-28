import type { AudioFeatureSet } from '../types';
import { analyzePcm, unpackAudioFeatures } from './SceneAudioAnalysis';
import type { AnalysisMessage, AnalysisRequest } from './analysis.worker';

function pcmChannels(audioBuffer: AudioBuffer) {
  // Feature extraction only reads the first two channels, so extra channels are never copied.
  const count = Math.min(2, audioBuffer.numberOfChannels);
  return Array.from({ length: count }, (_, index) => audioBuffer.getChannelData(index));
}

function runInWorker(audioBuffer: AudioBuffer, rate: number, onProgress?: (progress: number) => void, signal?: AbortSignal) {
  return new Promise<AudioFeatureSet>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Analysis aborted', 'AbortError'));
    const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => { signal?.removeEventListener('abort', abort); worker.terminate(); };
    const abort = () => { finish(); reject(new DOMException('Analysis aborted', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });

    worker.onmessage = (event: MessageEvent<AnalysisMessage>) => {
      const message = event.data;
      if (message.type === 'progress') return onProgress?.(message.progress);
      finish();
      if (message.type === 'done') resolve(unpackAudioFeatures(message.features));
      else reject(new Error(message.message));
    };
    worker.onerror = (event) => { finish(); reject(new Error(event.message || 'Audio analysis worker failed.')); };

    // AudioBuffer channel data cannot be transferred, so copy once and hand the copy over.
    const channels = pcmChannels(audioBuffer).map((channel) => channel.slice());
    const request: AnalysisRequest = { channels, sampleRate: audioBuffer.sampleRate, duration: audioBuffer.duration, rate };
    worker.postMessage(request, { transfer: channels.map((channel) => channel.buffer) });
  });
}

/**
 * Extracts per-frame visual features (spectrum, bands, onsets, stereo) on a worker thread.
 * Falls back to the main thread if workers are unavailable. Pass a signal to cancel a superseded run.
 */
export async function analyzeAudioBuffer(
  audioBuffer: AudioBuffer,
  rate = 60,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
): Promise<AudioFeatureSet> {
  if (typeof Worker === 'undefined') {
    return analyzePcm({ channels: pcmChannels(audioBuffer), sampleRate: audioBuffer.sampleRate, duration: audioBuffer.duration }, rate, onProgress);
  }
  return runInWorker(audioBuffer, rate, onProgress, signal);
}
