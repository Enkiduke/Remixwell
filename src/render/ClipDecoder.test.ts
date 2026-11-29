import { describe, expect, it } from 'vitest';
import { matrixRotation } from './ClipDecoder';

const fx = (a: number, b: number, c: number, d: number) => [a * 65536, b * 65536, 0, c * 65536, d * 65536, 0, 0, 0, 1 << 30];

describe('track matrix rotation', () => {
  it('reads plain quarter turns', () => {
    expect(matrixRotation(undefined)).toBe(0);
    expect(matrixRotation(fx(1, 0, 0, 1))).toBe(0);
    expect(matrixRotation(fx(0, 1, -1, 0))).toBe(1);
    expect(matrixRotation(fx(-1, 0, 0, -1))).toBe(2);
    expect(matrixRotation(fx(0, -1, 1, 0))).toBe(3);
  });

  it('rejects mirroring', () => {
    expect(matrixRotation(fx(-1, 0, 0, 1))).toBeNull();
    expect(matrixRotation(fx(0, 1, 1, 0))).toBeNull();
  });
});
