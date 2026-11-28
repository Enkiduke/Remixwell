import { describe, expect, it } from 'vitest';
import { encodeWav } from './wav';

function fakeBuffer(channels: Float32Array[], sampleRate = 48000) {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    duration: channels[0].length / sampleRate,
    getChannelData: (index: number) => channels[index],
  } as unknown as AudioBuffer;
}

describe('encodeWav', () => {
  it('writes a valid 16-bit stereo PCM header and interleaved, clipped samples', async () => {
    const left = Float32Array.of(0, 0.5, -0.5, 2);
    const right = Float32Array.of(1, -1, 0, -2);
    const wav = await encodeWav(fakeBuffer([left, right]), { bitDepth: 16 });
    const view = new DataView(wav);
    const text = (offset: number) => String.fromCharCode(...new Uint8Array(wav, offset, 4));

    expect(wav.byteLength).toBe(44 + 4 * 2 * 2);
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint32(4, true)).toBe(wav.byteLength - 8);
    expect(view.getUint16(22, true)).toBe(2); // channels
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(28, true)).toBe(48000 * 2 * 2); // byte rate
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(4 * 2 * 2);

    const samples = Array.from({ length: 8 }, (_, i) => view.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 32767, 16384, -32767, -16383, 0, 32767, -32767]);
  });

  it('writes 24-bit samples as three little-endian bytes', async () => {
    const wav = await encodeWav(fakeBuffer([Float32Array.of(1, -1, 0.25)]), { bitDepth: 24 });
    const bytes = new Uint8Array(wav, 44);
    expect(wav.byteLength).toBe(44 + 3 * 3);
    // +1.0 -> 0x7FFFFF, -1.0 -> 0x800001, 0.25 -> 0x200000
    expect(Array.from(bytes)).toEqual([0xff, 0xff, 0x7f, 0x01, 0x00, 0x80, 0x00, 0x00, 0x20]);
  });

  it('reports progress up to completion', async () => {
    const progress: number[] = [];
    await encodeWav(fakeBuffer([new Float32Array(600_000)]), { onProgress: (value) => progress.push(value) });
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.at(-1)).toBe(1);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
  });
});
