import { describe, expect, it } from 'vitest';
import { waveformPeaks } from './waveform';

const buffer = (channels: number[][]) => ({
  numberOfChannels: channels.length,
  getChannelData: (i: number) => Float32Array.from(channels[i]),
}) as unknown as AudioBuffer;

describe('waveform peaks', () => {
  it('takes the loudest sample across channels per bin', () => {
    const left = new Array(800).fill(0.1); const right = new Array(800).fill(0.1);
    right[404] = -0.9; // in the second bin of two
    const peaks = waveformPeaks(buffer([left, right]), 2);
    expect(peaks[0]).toBeCloseTo(0.1);
    expect(peaks[1]).toBeCloseTo(0.9);
  });

  it('caches per buffer', () => {
    const b = buffer([[0.5, 0.5, 0.5, 0.5]]);
    expect(waveformPeaks(b, 1)).toBe(waveformPeaks(b, 1));
  });
});
