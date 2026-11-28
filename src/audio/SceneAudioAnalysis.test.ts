import { describe, expect, it } from 'vitest';
import {
  analyzePcm, createFeatureAnalyzer, decodeAudioFeatures, packAudioFeatures, sampleAudioFeatures, unpackAudioFeatures,
} from './SceneAudioAnalysis';

function tone(frequency: number, duration = 0.45, sampleRate = 44100, rightGain = 1) {
  const length = Math.floor(duration * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const value = Math.sin(i / sampleRate * Math.PI * 2 * frequency) * 0.65;
    left[i] = value;
    right[i] = value * rightGain;
  }
  return { channels: [left, right], sampleRate, duration };
}

/** What the Electron main process does (with Buffer) before handing features to Remotion. */
function encodeLikeMainProcess(packed: ReturnType<typeof packAudioFeatures>) {
  const base64 = (array: Uint8Array | Float64Array) => btoa(String.fromCharCode(...new Uint8Array(array.buffer, array.byteOffset, array.byteLength)));
  return { rate: packed.rate, duration: packed.duration, frameCount: packed.frameCount, spectrum: base64(packed.spectrum), waveform: base64(packed.waveform), scalars: base64(packed.scalars) };
}

describe('scene audio analysis', () => {
  it('separates bass, midrange, and high tones', async () => {
    const bass = await analyzePcm(tone(80), 20);
    const mid = await analyzePcm(tone(1000), 20);
    const high = await analyzePcm(tone(8000), 20);
    const strongest = (frames: typeof bass.frames) => frames.reduce((best, frame) => frame.rms > best.rms ? frame : best);
    expect(strongest(bass.frames).bass).toBeGreaterThan(strongest(bass.frames).mid);
    expect(strongest(mid.frames).mid).toBeGreaterThan(strongest(mid.frames).bass);
    expect(strongest(high.frames).high).toBeGreaterThan(strongest(high.frames).mid);
  });

  it('reports stereo balance and interpolates frames', async () => {
    const features = await analyzePcm(tone(440, 0.45, 44100, 0.1), 20);
    expect(features.frames.some((frame) => frame.stereoBalance < -0.4)).toBe(true);
    const sampled = sampleAudioFeatures(features, 0.123);
    expect(sampled.spectrum).toHaveLength(64);
    expect(sampled.waveform).toHaveLength(128);
  });

  it('gives the same result however the frames are batched', () => {
    const input = tone(220, 1.2, 48000);
    const whole = createFeatureAnalyzer(input, 30);
    whole.processRange(0, whole.totalFrames);
    const batched = createFeatureAnalyzer(input, 30);
    for (let from = 0; from < batched.totalFrames; from += 7) batched.processRange(from, from + 7);
    const a = whole.finish();
    const b = batched.finish();
    expect(Array.from(b.scalars)).toEqual(Array.from(a.scalars));
    expect(Array.from(b.spectrum)).toEqual(Array.from(a.spectrum));
    expect(Array.from(b.waveform)).toEqual(Array.from(a.waveform));
  });

  it('handles tracks shorter than one analysis window and mono input', async () => {
    const mono = { channels: [tone(440, 0.01).channels[0]], sampleRate: 44100, duration: 0.01 };
    const features = await analyzePcm(mono, 60);
    expect(features.frames.length).toBeGreaterThan(0);
    for (const frame of features.frames) {
      expect(Number.isFinite(frame.rms)).toBe(true);
      expect(frame.stereoBalance).toBeCloseTo(0, 5);
    }
  });

  it('survives packing, base64 transport and decoding unchanged', async () => {
    const features = await analyzePcm(tone(330, 0.6, 44100, 0.5), 30);
    const packed = packAudioFeatures(features);
    expect(packed.frameCount).toBe(features.frames.length);

    for (const restored of [unpackAudioFeatures(packed), decodeAudioFeatures(encodeLikeMainProcess(packed))]) {
      expect(restored.rate).toBe(features.rate);
      expect(restored.frames).toHaveLength(features.frames.length);
      features.frames.forEach((frame, index) => {
        const other = restored.frames[index];
        expect(Array.from(other.spectrum)).toEqual(Array.from(frame.spectrum));
        expect(Array.from(other.waveform)).toEqual(Array.from(frame.waveform));
        expect(other.bass).toBe(frame.bass);
        expect(other.beatPulse).toBe(frame.beatPulse);
        expect(other.stereoCorrelation).toBe(frame.stereoCorrelation);
      });
    }
  });
});
