import type { AudioFeatureFrame, AudioFeatureSet, EncodedAudioFeatures, PackedAudioFeatures } from '../types';
import { clamp } from '../utils/math';

const FFT_SIZE = 2048;
const HALF_FFT = FFT_SIZE / 2;
const SPECTRUM_BANDS = 64;
const WAVEFORM_POINTS = 128;
const MIN_BAND_HZ = 35;
const MAX_BAND_HZ = 18000;

/** Per-frame scalar features are stored interleaved in one Float64Array; these are the slots. */
const SCALARS_PER_FRAME = 9;
const [BASS, MID, HIGH, RMS, CENTROID, ONSET, BEAT_PULSE, BALANCE, CORRELATION] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

// Tables shared by every analysis run: windowing, bit reversal and twiddle factors never change for a fixed FFT size.
const HANN_WINDOW = new Float64Array(FFT_SIZE);
const BIT_REVERSE = new Uint16Array(FFT_SIZE);
const TWIDDLE_COS = new Float64Array(HALF_FFT);
const TWIDDLE_SIN = new Float64Array(HALF_FFT);
(function buildFftTables() {
  const bits = Math.log2(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    HANN_WINDOW[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
    let reversed = 0;
    for (let bit = 0; bit < bits; bit++) if (i & (1 << bit)) reversed |= 1 << (bits - 1 - bit);
    BIT_REVERSE[i] = reversed;
  }
  for (let k = 0; k < HALF_FFT; k++) {
    TWIDDLE_COS[k] = Math.cos((-2 * Math.PI * k) / FFT_SIZE);
    TWIDDLE_SIN[k] = Math.sin((-2 * Math.PI * k) / FFT_SIZE);
  }
})();

/** In-place radix-2 FFT for input that was already written in bit-reversed order. */
function fftButterflies(real: Float64Array, imag: Float64Array) {
  for (let len = 2; len <= FFT_SIZE; len <<= 1) {
    const half = len >> 1;
    const step = FFT_SIZE / len;
    for (let i = 0; i < FFT_SIZE; i += len) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j;
        const b = a + half;
        const wr = TWIDDLE_COS[k];
        const wi = TWIDDLE_SIN[k];
        const vR = real[b] * wr - imag[b] * wi;
        const vI = real[b] * wi + imag[b] * wr;
        real[b] = real[a] - vR;
        imag[b] = imag[a] - vI;
        real[a] += vR;
        imag[a] += vI;
      }
    }
  }
}

function buildBandLayout(sampleRate: number) {
  const maxHz = Math.min(MAX_BAND_HZ, sampleRate / 2);
  const lowBin = new Uint16Array(SPECTRUM_BANDS);
  const highBin = new Uint16Array(SPECTRUM_BANDS);
  const centerHz = new Float64Array(SPECTRUM_BANDS);
  let maxBin = 1;
  for (let band = 0; band < SPECTRUM_BANDS; band++) {
    const lowHz = MIN_BAND_HZ * Math.pow(maxHz / MIN_BAND_HZ, band / SPECTRUM_BANDS);
    const highHz = MIN_BAND_HZ * Math.pow(maxHz / MIN_BAND_HZ, (band + 1) / SPECTRUM_BANDS);
    lowBin[band] = Math.max(1, Math.floor((lowHz * FFT_SIZE) / sampleRate));
    highBin[band] = Math.min(HALF_FFT, Math.max(lowBin[band] + 1, Math.ceil((highHz * FFT_SIZE) / sampleRate)));
    centerHz[band] = Math.sqrt(lowHz * highHz);
    maxBin = Math.max(maxBin, highBin[band]);
  }
  return { maxHz, lowBin, highBin, centerHz, maxBin };
}

function averageRange(values: Uint8Array, offset: number, from: number, to: number) {
  let sum = 0;
  for (let i = from; i < to; i++) sum += values[offset + i];
  return sum / ((to - from) * 255);
}

export interface PcmAnalysisInput {
  channels: Float32Array[];
  sampleRate: number;
  duration: number;
}

export function unpackAudioFeatures(packed: PackedAudioFeatures): AudioFeatureSet {
  const { spectrum, waveform, scalars } = packed;
  const frames: AudioFeatureFrame[] = new Array(packed.frameCount);
  for (let index = 0; index < packed.frameCount; index++) {
    const s = index * SCALARS_PER_FRAME;
    frames[index] = {
      spectrum: spectrum.subarray(index * SPECTRUM_BANDS, (index + 1) * SPECTRUM_BANDS),
      waveform: waveform.subarray(index * WAVEFORM_POINTS, (index + 1) * WAVEFORM_POINTS),
      bass: scalars[s + BASS], mid: scalars[s + MID], high: scalars[s + HIGH], rms: scalars[s + RMS],
      centroid: scalars[s + CENTROID], onset: scalars[s + ONSET], beatPulse: scalars[s + BEAT_PULSE],
      stereoBalance: scalars[s + BALANCE], stereoCorrelation: scalars[s + CORRELATION],
    };
  }
  return { rate: packed.rate, duration: packed.duration, frames };
}

/**
 * Incremental feature extractor. All scratch memory is allocated once, so a run allocates nothing per frame.
 * Call `processRange` until `totalFrames` is covered, then `finish`.
 */
export function createFeatureAnalyzer(input: PcmAnalysisInput, rate = 60) {
  const left = input.channels[0] ?? new Float32Array(0);
  const right = input.channels[1] ?? left;
  const { sampleRate } = input;
  const totalFrames = Math.max(1, Math.ceil(input.duration * rate));
  const layout = buildBandLayout(sampleRate);

  const spectrumAll = new Uint8Array(totalFrames * SPECTRUM_BANDS);
  const waveformAll = new Uint8Array(totalFrames * WAVEFORM_POINTS);
  const scalars = new Float64Array(totalFrames * SCALARS_PER_FRAME);
  const real = new Float64Array(FFT_SIZE);
  const imag = new Float64Array(FFT_SIZE);
  const rawMagnitudes = new Float64Array(HALF_FFT);
  let bandMagnitudes = new Float64Array(SPECTRUM_BANDS);
  let previousMagnitudes = new Float64Array(SPECTRUM_BANDS);
  let onsetAverage = 0;
  let beatPulse = 0;

  const processFrame = (frameIndex: number) => {
    const center = Math.floor((frameIndex / rate) * sampleRate);
    const start = center - HALF_FFT;
    let sumSquares = 0;
    let stereoLeft = 0;
    let stereoRight = 0;
    let cross = 0;

    imag.fill(0);
    if (start >= 0 && start + FFT_SIZE <= left.length && start + FFT_SIZE <= right.length) {
      for (let i = 0; i < FFT_SIZE; i++) {
        const l = left[start + i];
        const r = right[start + i];
        const mono = (l + r) * 0.5;
        real[BIT_REVERSE[i]] = mono * HANN_WINDOW[i];
        sumSquares += mono * mono;
        stereoLeft += l * l;
        stereoRight += r * r;
        cross += l * r;
      }
    } else {
      // Frames that overhang either end of the track read silence (or the left channel when the right one runs out).
      for (let i = 0; i < FFT_SIZE; i++) {
        const sampleIndex = start + i;
        const l = sampleIndex >= 0 && sampleIndex < left.length ? left[sampleIndex] : 0;
        const r = sampleIndex >= 0 && sampleIndex < right.length ? right[sampleIndex] : l;
        const mono = (l + r) * 0.5;
        real[BIT_REVERSE[i]] = mono * HANN_WINDOW[i];
        sumSquares += mono * mono;
        stereoLeft += l * l;
        stereoRight += r * r;
        cross += l * r;
      }
    }

    fftButterflies(real, imag);
    for (let bin = 1; bin < layout.maxBin; bin++) rawMagnitudes[bin] = Math.sqrt(real[bin] * real[bin] + imag[bin] * imag[bin]) / FFT_SIZE;

    const spectrumOffset = frameIndex * SPECTRUM_BANDS;
    let weightedFrequency = 0;
    let magnitudeTotal = 0;
    for (let band = 0; band < SPECTRUM_BANDS; band++) {
      let magnitude = 0;
      for (let bin = layout.lowBin[band]; bin < layout.highBin[band]; bin++) if (rawMagnitudes[bin] > magnitude) magnitude = rawMagnitudes[bin];
      bandMagnitudes[band] = magnitude;
      const db = 20 * Math.log10(Math.max(1e-8, magnitude));
      spectrumAll[spectrumOffset + band] = Math.round(clamp((db + 75) / 70) * 255);
      weightedFrequency += layout.centerHz[band] * magnitude;
      magnitudeTotal += magnitude;
    }

    let flux = 0;
    for (let band = 0; band < SPECTRUM_BANDS; band++) flux += Math.max(0, bandMagnitudes[band] - previousMagnitudes[band]);
    const swap = previousMagnitudes;
    previousMagnitudes = bandMagnitudes;
    bandMagnitudes = swap;
    onsetAverage = onsetAverage * 0.94 + flux * 0.06;
    const onset = clamp(flux / Math.max(1e-5, onsetAverage * 3.2));
    beatPulse *= 0.86;
    if (onset > 0.62) beatPulse = Math.max(beatPulse, onset);

    const waveformOffset = frameIndex * WAVEFORM_POINTS;
    const waveformStart = center - Math.floor(WAVEFORM_POINTS / 2);
    for (let i = 0; i < WAVEFORM_POINTS; i++) {
      const sampleIndex = waveformStart + i;
      const l = sampleIndex >= 0 && sampleIndex < left.length ? left[sampleIndex] : 0;
      const r = sampleIndex >= 0 && sampleIndex < right.length ? right[sampleIndex] : l;
      waveformAll[waveformOffset + i] = Math.round(clamp(((l + r) * 0.5 + 1) * 0.5) * 255);
    }

    const leftRms = Math.sqrt(stereoLeft / FFT_SIZE);
    const rightRms = Math.sqrt(stereoRight / FFT_SIZE);
    const s = frameIndex * SCALARS_PER_FRAME;
    scalars[s + BASS] = averageRange(spectrumAll, spectrumOffset, 0, 18);
    scalars[s + MID] = averageRange(spectrumAll, spectrumOffset, 18, 43);
    scalars[s + HIGH] = averageRange(spectrumAll, spectrumOffset, 43, 64);
    scalars[s + RMS] = clamp(Math.sqrt(sumSquares / FFT_SIZE) * 3.2);
    scalars[s + CENTROID] = clamp((weightedFrequency / Math.max(1e-8, magnitudeTotal)) / layout.maxHz);
    scalars[s + ONSET] = onset;
    scalars[s + BEAT_PULSE] = beatPulse;
    scalars[s + BALANCE] = clamp((rightRms - leftRms) / Math.max(1e-6, rightRms + leftRms), -1, 1);
    scalars[s + CORRELATION] = clamp(cross / Math.max(1e-6, Math.sqrt(stereoLeft * stereoRight)), -1, 1);
  };

  return {
    totalFrames,
    /** Frames must be processed in order: onset detection carries state from one frame to the next. */
    processRange(from: number, to: number) {
      for (let frame = from; frame < Math.min(to, totalFrames); frame++) processFrame(frame);
    },
    finish(): PackedAudioFeatures {
      return { rate, duration: input.duration, frameCount: totalFrames, spectrum: spectrumAll, waveform: waveformAll, scalars };
    },
  };
}

const MAIN_THREAD_SLICE_MS = 12;

/**
 * Main-thread analysis that yields to the event loop between short slices. The app normally uses the worker
 * (see analyzeAudioBuffer in analysisClient.ts); this is the fallback and what the unit tests exercise.
 */
export async function analyzePcm(
  input: PcmAnalysisInput,
  rate = 60,
  onProgress?: (progress: number) => void,
): Promise<AudioFeatureSet> {
  const analyzer = createFeatureAnalyzer(input, rate);
  let sliceEnds = performance.now() + MAIN_THREAD_SLICE_MS;
  for (let frame = 0; frame < analyzer.totalFrames; frame += 16) {
    analyzer.processRange(frame, frame + 16);
    if (performance.now() >= sliceEnds) {
      onProgress?.(frame / analyzer.totalFrames);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      sliceEnds = performance.now() + MAIN_THREAD_SLICE_MS;
    }
  }
  onProgress?.(1);
  return unpackAudioFeatures(analyzer.finish());
}

export const EMPTY_AUDIO_FEATURE: AudioFeatureFrame = {
  spectrum: new Uint8Array(SPECTRUM_BANDS), waveform: new Uint8Array(WAVEFORM_POINTS).fill(128),
  bass: 0, mid: 0, high: 0, rms: 0, centroid: 0, onset: 0, beatPulse: 0, stereoBalance: 0, stereoCorrelation: 1,
};

export function sampleAudioFeatures(features: AudioFeatureSet | undefined, time: number): AudioFeatureFrame {
  if (!features?.frames.length) return EMPTY_AUDIO_FEATURE;
  const position = clamp(time * features.rate, 0, features.frames.length - 1);
  const index = Math.floor(position);
  const nextIndex = Math.min(features.frames.length - 1, index + 1);
  const mix = position - index;
  if (mix <= 0.001 || index === nextIndex) return features.frames[index];
  const a = features.frames[index];
  const b = features.frames[nextIndex];
  const spectrum = new Uint8Array(a.spectrum.length);
  const waveform = new Uint8Array(a.waveform.length);
  for (let i = 0; i < spectrum.length; i++) spectrum[i] = Math.round(a.spectrum[i] + (b.spectrum[i] - a.spectrum[i]) * mix);
  for (let i = 0; i < waveform.length; i++) waveform[i] = Math.round(a.waveform[i] + (b.waveform[i] - a.waveform[i]) * mix);
  const lerp = (x: number, y: number) => x + (y - x) * mix;
  return {
    spectrum, waveform,
    bass: lerp(a.bass, b.bass), mid: lerp(a.mid, b.mid), high: lerp(a.high, b.high), rms: lerp(a.rms, b.rms),
    centroid: lerp(a.centroid, b.centroid), onset: lerp(a.onset, b.onset), beatPulse: lerp(a.beatPulse, b.beatPulse),
    stereoBalance: lerp(a.stereoBalance, b.stereoBalance), stereoCorrelation: lerp(a.stereoCorrelation, b.stereoCorrelation),
  };
}

/**
 * Causal exponential smoothing of the audio features as a pure function of `time`: the weighted mean of the frames
 * in the `tau` seconds before it. Nothing is carried between calls, so a frame renders identically in a 60 Hz
 * preview, a 144 Hz preview and an out-of-order export. The waveform is returned unsmoothed (averaging an
 * oscillating signal flattens it).
 */
export function sampleSmoothedAudioFeatures(features: AudioFeatureSet | undefined, time: number, tau: number): AudioFeatureFrame {
  const current = sampleAudioFeatures(features, time);
  if (!features?.frames.length || tau < 0.005) return current;
  const step = Math.max(1 / features.rate, tau / 4);
  const taps = Math.min(16, Math.ceil(tau * 3 / step) + 1);
  const spectrum = new Float64Array(current.spectrum.length);
  const sums = { bass: 0, mid: 0, high: 0, rms: 0, centroid: 0, onset: 0, beatPulse: 0, stereoBalance: 0, stereoCorrelation: 0 };
  let weightSum = 0;
  for (let k = 0; k < taps; k++) {
    // Lagged taps read the nearest analysis frame: no interpolation, so no per-tap allocation (the taps overlap anyway).
    const frame = k === 0 ? current : features.frames[clamp(Math.round((time - k * step) * features.rate), 0, features.frames.length - 1)];
    const weight = Math.exp(-k * step / tau);
    weightSum += weight;
    for (let i = 0; i < spectrum.length; i++) spectrum[i] += frame.spectrum[i] * weight;
    for (const key of Object.keys(sums) as Array<keyof typeof sums>) sums[key] += frame[key] * weight;
  }
  const smoothed = new Uint8Array(spectrum.length);
  for (let i = 0; i < spectrum.length; i++) smoothed[i] = Math.round(spectrum[i] / weightSum);
  return {
    spectrum: smoothed, waveform: current.waveform,
    bass: sums.bass / weightSum, mid: sums.mid / weightSum, high: sums.high / weightSum, rms: sums.rms / weightSum,
    centroid: sums.centroid / weightSum, onset: sums.onset / weightSum, beatPulse: sums.beatPulse / weightSum,
    stereoBalance: sums.stereoBalance / weightSum, stereoCorrelation: sums.stereoCorrelation / weightSum,
  };
}

/** Flattens a feature set into the binary form used to hand analysis to another thread or process. */
export function packAudioFeatures(features: AudioFeatureSet): PackedAudioFeatures {
  const frameCount = features.frames.length;
  const spectrum = new Uint8Array(frameCount * SPECTRUM_BANDS);
  const waveform = new Uint8Array(frameCount * WAVEFORM_POINTS);
  const scalars = new Float64Array(frameCount * SCALARS_PER_FRAME);
  features.frames.forEach((frame, index) => {
    spectrum.set(frame.spectrum, index * SPECTRUM_BANDS);
    waveform.set(frame.waveform, index * WAVEFORM_POINTS);
    const s = index * SCALARS_PER_FRAME;
    scalars[s + BASS] = frame.bass; scalars[s + MID] = frame.mid; scalars[s + HIGH] = frame.high; scalars[s + RMS] = frame.rms;
    scalars[s + CENTROID] = frame.centroid; scalars[s + ONSET] = frame.onset; scalars[s + BEAT_PULSE] = frame.beatPulse;
    scalars[s + BALANCE] = frame.stereoBalance; scalars[s + CORRELATION] = frame.stereoCorrelation;
  });
  return { rate: features.rate, duration: features.duration, frameCount, spectrum, waveform, scalars };
}

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Inverse of the base64 encoding the Electron main process applies before handing features to Remotion. */
export function decodeAudioFeatures(encoded: EncodedAudioFeatures): AudioFeatureSet {
  const scalarBytes = decodeBase64(encoded.scalars);
  return unpackAudioFeatures({
    rate: encoded.rate,
    duration: encoded.duration,
    frameCount: encoded.frameCount,
    spectrum: decodeBase64(encoded.spectrum),
    waveform: decodeBase64(encoded.waveform),
    scalars: new Float64Array(scalarBytes.buffer, scalarBytes.byteOffset, scalarBytes.byteLength / Float64Array.BYTES_PER_ELEMENT),
  });
}
