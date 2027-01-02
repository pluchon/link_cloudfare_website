import { describe, expect, it } from 'vitest';
import { createDealer } from './dealer';

describe('jelly dealer', () => {
  it('deals progressive tile bags as maxTile advances across stages', () => {
    const dealer = createDealer();
    const numSort = (a: number, b: number) => a - b;

    expect(Array.from({ length: 12 }, () => dealer.value(16)).sort(numSort)).toEqual([
      2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8,
    ]);
    expect(Array.from({ length: 4 }, dealer.side).sort(numSort)).toEqual([-1, -1, 1, 1]);

    // 达到 64 立即切入中盘牌堆并混入 16
    expect(Array.from({ length: 14 }, () => dealer.value(64)).sort(numSort)).toEqual([
      2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8, 8, 16, 16,
    ]);

    // 达到 256 切入后盘牌堆并混入 16 与 32，同时保留 2 与 4
    expect(Array.from({ length: 16 }, () => dealer.value(256)).sort(numSort)).toEqual([
      2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32,
    ]);
  });

  it('preserves remaining cards across snapshot and restore', () => {
    const first = createDealer();
    const drawn = Array.from({ length: 5 }, () => first.value(8));
    const saved = first.snapshot();

    const restored = createDealer(saved);
    const rest = Array.from({ length: 7 }, () => restored.value(8));
    expect([...drawn, ...rest].sort((a, b) => a - b)).toEqual([2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8]);
  });
});
