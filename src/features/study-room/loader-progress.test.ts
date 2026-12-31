import { describe, expect, it } from 'vitest';
import {
  getPortalLoaderLabel,
  getRuinLayerProgress,
  getStudyLoaderLabel,
  getStudyLoaderPercent,
  STUDY_LOADER_DONE_LABEL,
  STUDY_LOADER_STAGES,
} from './loader-progress';

describe('study-room loader progression', () => {
  it('walks through all 7 narrative stages in order and only enters ready state at 100%', () => {
    expect(getStudyLoaderLabel(0, false)).toBe('正在推开书房大门');
    expect(getStudyLoaderLabel(0.15, false)).toBe('正在推开书房大门');
    expect(getStudyLoaderLabel(0.16, false)).toBe('正在整理书架');
    expect(getStudyLoaderLabel(0.34, false)).toBe('正在打开电脑');
    expect(getStudyLoaderLabel(0.52, false)).toBe('正在进一步整理');
    expect(getStudyLoaderLabel(0.7, false)).toBe('快好了');
    expect(getStudyLoaderLabel(0.86, false)).toBe('再等等');
    // 未真正首帧就绪前即使接近 1 也不抢跑「准备完毕」，百分比停在 95%
    expect(getStudyLoaderPercent(0.95, false)).toBe(95);
    expect(getStudyLoaderPercent(0.996, false)).toBe(95);
    expect(getStudyLoaderLabel(0.996, false)).toBe('再等等');
    // 首帧就绪后 96%~99% 顺滑递增但仍保持「再等等」，仅到 100% 才同步切换「准备完毕」
    expect(getStudyLoaderPercent(0.97, true)).toBe(97);
    expect(getStudyLoaderLabel(0.97, true)).toBe('再等等');
    expect(getStudyLoaderPercent(0.995, true)).toBe(99);
    expect(getStudyLoaderLabel(0.995, true)).toBe('再等等');
    expect(getStudyLoaderPercent(0.996, true)).toBe(100);
    expect(getStudyLoaderLabel(0.996, true)).toBe(STUDY_LOADER_DONE_LABEL);
    expect(getStudyLoaderPercent(1, true)).toBe(100);
    expect(getStudyLoaderLabel(1, true)).toBe('准备完毕');
    expect(STUDY_LOADER_STAGES).toHaveLength(6);
  });

  it('reuses study-room stages for / and concise destination labels for other routes', () => {
    expect(getPortalLoaderLabel(0.2, false, '/', '正在推开书房大门')).toBe('正在整理书架');
    expect(getPortalLoaderLabel(1, true, '/', '正在推开书房大门')).toBe('准备完毕');

    expect(getPortalLoaderLabel(0.1, false, '/tool/', '正在前往「工具」')).toBe('正在前往「工具」');
    expect(getPortalLoaderLabel(0.71, false, '/tool/', '正在前往「工具」')).toBe(
      '正在前往「工具」',
    );
    expect(getPortalLoaderLabel(0.72, false, '/tool/', '正在前往「工具」')).toBe('快好了');
    expect(getPortalLoaderLabel(0.88, false, '/tool/', '正在前往「工具」')).toBe('再等等');
    expect(getPortalLoaderLabel(0.99, true, '/gallery/', '正在前往「诺诺的画廊」')).toBe('再等等');
    expect(getPortalLoaderLabel(1, true, '/gallery/', '正在前往「诺诺的画廊」')).toBe('准备完毕');
  });

  it('clamps non-finite or out-of-range inputs safely', () => {
    expect(getStudyLoaderLabel(-0.5, false)).toBe('正在推开书房大门');
    expect(getStudyLoaderLabel(Number.NaN, false)).toBe('正在推开书房大门');
    expect(getStudyLoaderLabel(1.5, true)).toBe('准备完毕');
  });

  it('reveals the 5 medieval ruin layers monotonically from 0 to 1', () => {
    expect(getRuinLayerProgress(0)).toEqual([0, 0, 0, 0, 0]);
    expect(getRuinLayerProgress(1)).toEqual([1, 1, 1, 1, 1]);

    const early = getRuinLayerProgress(0.08);
    expect(early[0]).toBeGreaterThan(0);
    expect(early[1]).toBe(0);
    expect(early[4]).toBe(0);

    const mid = getRuinLayerProgress(0.5);
    expect(mid[0]).toBe(1);
    expect(mid[1]).toBeGreaterThan(0.8);
    expect(mid[2]).toBeGreaterThan(0.2);
    expect(mid[3]).toBe(0);
    expect(mid[4]).toBe(0);

    // 任意递增进度都保证每一层单调不减
    let prev = getRuinLayerProgress(0);
    for (let i = 1; i <= 20; i++) {
      const next = getRuinLayerProgress(i / 20);
      for (let layer = 0; layer < 5; layer++) {
        expect(next[layer]).toBeGreaterThanOrEqual(prev[layer]);
      }
      prev = next;
    }
  });
});
