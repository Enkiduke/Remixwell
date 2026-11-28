import type { PackedAudioFeatures } from '../types';
import { createFeatureAnalyzer, type PcmAnalysisInput } from './SceneAudioAnalysis';

export interface AnalysisRequest extends PcmAnalysisInput {
  rate: number;
}

export type AnalysisMessage =
  | { type: 'progress'; progress: number }
  | { type: 'done'; features: PackedAudioFeatures }
  | { type: 'error'; message: string };

const PROGRESS_STEP_FRAMES = 600;

self.onmessage = (event: MessageEvent<AnalysisRequest>) => {
  const post = (message: AnalysisMessage, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
  try {
    const { rate, ...input } = event.data;
    const analyzer = createFeatureAnalyzer(input, rate);
    for (let frame = 0; frame < analyzer.totalFrames; frame += PROGRESS_STEP_FRAMES) {
      analyzer.processRange(frame, frame + PROGRESS_STEP_FRAMES);
      post({ type: 'progress', progress: Math.min(1, (frame + PROGRESS_STEP_FRAMES) / analyzer.totalFrames) });
    }
    const features = analyzer.finish();
    post({ type: 'done', features }, [features.spectrum.buffer, features.waveform.buffer, features.scalars.buffer]);
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
