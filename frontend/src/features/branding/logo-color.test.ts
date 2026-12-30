import { describe, expect, it } from 'vitest';
import { dominantColor } from './logo-color';

const pixels = (...runs: Array<[count: number, rgba: [number, number, number, number]]>) =>
  runs.flatMap(([count, rgba]) => Array.from({ length: count }, () => rgba).flat());

describe('colour suggested from a logo', () => {
  it('takes the main colour, not the white background or black text', () => {
    expect(
      dominantColor(
        pixels(
          [600, [255, 255, 255, 255]],
          [200, [0, 0, 0, 255]],
          [150, [200, 16, 46, 255]],
          [50, [20, 90, 200, 255]],
        ),
      ),
    ).toBe('#c8102e');
  });

  it('ignores transparent pixels', () => {
    expect(dominantColor(pixels([500, [255, 0, 0, 0]], [10, [0, 100, 0, 255]]))).toBe('#006400');
  });

  it('suggests nothing for a black-and-white or empty image', () => {
    expect(dominantColor(pixels([10, [0, 0, 0, 255]], [10, [128, 128, 128, 255]]))).toBeNull();
    expect(dominantColor([])).toBeNull();
  });
});
