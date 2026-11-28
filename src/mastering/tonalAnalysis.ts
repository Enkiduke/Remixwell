import type { MasteringAnalysis } from '../types';
import { clamp01 } from '../utils/math';

export type TonalShape = Omit<MasteringAnalysis, 'inputLufs' | 'inputTruePeak' | 'outputLufs' | 'sampleRate' | 'channels'>;

/** Upper bound on samples visited, so the cost stays flat however long the track is. */
const MAX_ANALYSIS_SAMPLES = 500_000;

function lowpassAlpha(cutoff: number, sampleRate: number, stride: number): number {
  const rc = 1 / (2 * Math.PI * cutoff);
  const dt = stride / sampleRate;
  return dt / (rc + dt);
}

/** Cheap, strided estimate of tonal balance, dynamic range, stereo width and clipping risk. */
export function analyzeTonalShape(audioBuffer: AudioBuffer): TonalShape {
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const channelCount = audioBuffer.numberOfChannels;
  const left = audioBuffer.getChannelData(0);
  const right = channelCount > 1 ? audioBuffer.getChannelData(1) : left;
  const stride = Math.max(1, Math.floor(length / MAX_ANALYSIS_SAMPLES));
  const lowAlpha = lowpassAlpha(180, sampleRate, stride);
  const mudLowAlpha = lowpassAlpha(160, sampleRate, stride);
  const mudHighAlpha = lowpassAlpha(520, sampleRate, stride);
  const highAlpha = lowpassAlpha(6000, sampleRate, stride);

  let lowState = 0;
  let mudLowState = 0;
  let mudHighState = 0;
  let highSmooth = 0;
  let totalSq = 0;
  let lowSq = 0;
  let lowMidSq = 0;
  let highSq = 0;
  let sideSq = 0;
  let peak = 0;
  let clipped = 0;
  let count = 0;

  for (let i = 0; i < length; i += stride) {
    const mid = (left[i] + right[i]) * 0.5;
    const side = channelCount > 1 ? (left[i] - right[i]) * 0.5 : 0;
    const abs = Math.abs(mid);

    lowState += lowAlpha * (mid - lowState);
    mudLowState += mudLowAlpha * (mid - mudLowState);
    mudHighState += mudHighAlpha * (mid - mudHighState);
    highSmooth += highAlpha * (mid - highSmooth);

    const lowMid = mudHighState - mudLowState;
    const high = mid - highSmooth;

    totalSq += mid * mid;
    lowSq += lowState * lowState;
    lowMidSq += lowMid * lowMid;
    highSq += high * high;
    sideSq += side * side;
    if (abs > peak) peak = abs;
    if (abs > 0.98) clipped++;
    count++;
  }

  const samples = Math.max(1, count);
  const totalRms = Math.sqrt(totalSq / samples);
  const lowRms = Math.sqrt(lowSq / samples);
  const lowMidRms = Math.sqrt(lowMidSq / samples);
  const highRms = Math.sqrt(highSq / samples);
  const sideRms = Math.sqrt(sideSq / samples);
  const safeTotal = Math.max(totalRms, 0.000001);
  const highEndEnergy = clamp01(highRms / safeTotal);

  return {
    spectralBalance: highEndEnergy > 0.42 ? 'bright' : highEndEnergy < 0.18 ? 'dark' : 'balanced',
    lowEndEnergy: clamp01(lowRms / safeTotal),
    lowMidEnergy: clamp01(lowMidRms / safeTotal),
    highEndEnergy,
    roughDynamicRange: peak > 0 && totalRms > 0 ? 20 * Math.log10(peak / totalRms) : null,
    // Mid energy equals total energy here, so width is simply side relative to total.
    stereoWidthEstimate: channelCount > 1 ? Math.max(0, Math.min(200, (sideRms / Math.max(0.000001, totalRms)) * 100)) : 0,
    clippingRisk: clipped / samples,
  };
}
