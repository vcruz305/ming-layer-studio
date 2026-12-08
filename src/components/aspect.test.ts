import { describe, expect, it } from 'vitest';
import { sizeForAspect, roundTo16 } from './aspect';

describe('sizeForAspect', () => {
  it('uses the long edge for the dominant side', () => {
    expect(sizeForAspect('1:1', 1024)).toEqual({ width: 1024, height: 1024 });
    expect(sizeForAspect('16:9', 1024)).toEqual({ width: 1024, height: 576 });
    expect(sizeForAspect('4:3', 2048)).toEqual({ width: 2048, height: 1536 });
  });

  it('flips portrait presets', () => {
    expect(sizeForAspect('9:16', 1024)).toEqual({ width: 576, height: 1024 });
    expect(sizeForAspect('3:4', 512)).toEqual({ width: 384, height: 512 });
  });

  it('always returns multiples of 16', () => {
    for (const a of ['1:1', '4:3', '3:4', '16:9', '9:16'] as const) {
      for (const long of [512, 768, 1000, 1024, 1536, 2048]) {
        const { width, height } = sizeForAspect(a, long);
        expect(width % 16).toBe(0);
        expect(height % 16).toBe(0);
      }
    }
  });

  it('clamps to 256..2048', () => {
    expect(sizeForAspect('1:1', 4096)).toEqual({ width: 2048, height: 2048 });
    expect(sizeForAspect('1:1', 10)).toEqual({ width: 256, height: 256 });
  });

  it('roundTo16 never returns less than 16', () => {
    expect(roundTo16(1)).toBe(16);
    expect(roundTo16(1000)).toBe(1008);
  });
});
