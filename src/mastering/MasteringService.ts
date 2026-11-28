import type { MasteringAnalysis, MasteringSettings } from '../types';
import { toWorkerSettings } from './presets';
import { analyzeTonalShape } from './tonalAnalysis';

type ProgressCallback = (progress: number, message: string) => void;

interface WorkerPending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: ProgressCallback;
}

interface WorkerRenderResult {
  channels: Float32Array<ArrayBuffer>[];
  lufs?: number;
  measuredLufs?: number;
}

export interface MasteringResult {
  audioBuffer: AudioBuffer;
  outputLufs: number | null;
}

/** Thin request/response wrapper around the DSP worker. The worker is created on demand and replaced if it dies. */
export class MasteringService {
  private worker: Worker | null = null;
  private pending = new Map<number, WorkerPending>();
  private nextId = 1;

  async analyze(audioBuffer: AudioBuffer): Promise<MasteringAnalysis> {
    // Structured clone copies the samples, so the AudioBuffer's own channel data can be passed as-is.
    const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, index) => audioBuffer.getChannelData(index));
    const loudness = await this.send<{ lufs: number; peakDB: number }>('ANALYZE_LOUDNESS', { channels, sampleRate: audioBuffer.sampleRate });

    return {
      inputLufs: Number.isFinite(loudness.lufs) ? loudness.lufs : null,
      inputTruePeak: Number.isFinite(loudness.peakDB) ? loudness.peakDB : null,
      outputLufs: null,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels,
      ...analyzeTonalShape(audioBuffer),
    };
  }

  async render(audioBuffer: AudioBuffer, settings: MasteringSettings, onProgress?: ProgressCallback): Promise<MasteringResult> {
    // AudioBuffer channel data can't be transferred, so copy once and transfer the copies.
    const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, index) => audioBuffer.getChannelData(index).slice());
    const result = await this.send<WorkerRenderResult>(
      'RENDER_FULL_CHAIN',
      { channels, sampleRate: audioBuffer.sampleRate, settings: toWorkerSettings(settings), mode: 'export' },
      onProgress,
      channels.map((channel) => channel.buffer),
    );

    return {
      audioBuffer: this.createAudioBuffer(result.channels, audioBuffer.sampleRate),
      outputLufs: Number.isFinite(result.measuredLufs) ? result.measuredLufs ?? null : null,
    };
  }

  /** Abandons in-flight work (the worker cannot be interrupted, so it is replaced). Pending calls reject. */
  cancel() {
    this.reset(new Error('Mastering canceled.'));
  }

  dispose() {
    this.reset(new Error('Mastering worker stopped.'));
  }

  private reset(reason: Error) {
    this.worker?.terminate();
    this.worker = null;
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const request of pending) request.reject(reason);
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./vendor/workers/dsp-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent) => this.handleMessage(event);
    worker.onerror = (event) => this.reset(new Error(event.message || 'Mastering worker failed to load.'));
    this.worker = worker;
    return worker;
  }

  private handleMessage(event: MessageEvent) {
    const data = event.data as {
      id?: number;
      type?: string;
      success?: boolean;
      result?: unknown;
      error?: string;
      progress?: number;
      status?: string;
    };
    if (typeof data.id !== 'number') return;
    const pending = this.pending.get(data.id);
    if (!pending) return;

    if (data.type === 'PROGRESS') {
      pending.onProgress?.(Math.max(0, Math.min(1, data.progress ?? 0)), data.status ?? 'Working');
      return;
    }

    this.pending.delete(data.id);
    if (data.success) pending.resolve(data.result);
    else pending.reject(new Error(data.error || 'Mastering render failed.'));
  }

  private send<T>(type: string, data: object, onProgress?: ProgressCallback, transferables: Transferable[] = []): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject, onProgress });
      try {
        worker.postMessage({ type, id, data }, transferables);
      } catch (error) {
        this.pending.delete(id);
        reject(error as Error);
      }
    });
  }

  private createAudioBuffer(channels: Float32Array<ArrayBuffer>[], sampleRate: number): AudioBuffer {
    const audioBuffer = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0]?.length ?? 0, sampleRate });
    channels.forEach((channel, index) => audioBuffer.copyToChannel(channel, index));
    return audioBuffer;
  }
}
