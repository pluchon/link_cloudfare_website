export interface LoaderStageStep {
  readonly minRatio: number;
  readonly label: string;
}

/**
 * 书房加载叙事文案阶梯（按单调递增的展示进度触发，完成态固定切到「准备完毕」）。
 */
export const STUDY_LOADER_STAGES: readonly LoaderStageStep[] = [
  { minRatio: 0, label: '正在推开书房大门' },
  { minRatio: 0.16, label: '正在整理书架' },
  { minRatio: 0.34, label: '正在打开电脑' },
  { minRatio: 0.52, label: '正在进一步整理' },
  { minRatio: 0.7, label: '快好了' },
  { minRatio: 0.86, label: '再等等' },
];

export const STUDY_LOADER_DONE_LABEL = '准备完毕';

export interface RuinLayerRange {
  readonly start: number;
  readonly end: number;
}

/**
 * 山巅中世纪修道院废墟五层逐笔勾勒区间：
 * 1. 三组层叠远山、虚线云岚、点刻谷雾与弦月星轨
 * 2. 中景正面单点透视哥特修道院废墟主体与两翼残垣
 * 3. 顺滑交织双线哥特柳叶窗棂、克制暖虚线残影与山坡踏石草径
 * 4. 立面受影衬色、铜版排线砌缝、点刻投尘与近景重墨残石/倒伏石柱
 * 5. 邻近色石缝古枝、攀援常春藤、风中野草、净空弦月、飞鸟与强调色四芒星
 */
export const RUIN_LAYER_RANGES: readonly [
  RuinLayerRange,
  RuinLayerRange,
  RuinLayerRange,
  RuinLayerRange,
  RuinLayerRange,
] = [
  { start: 0.0, end: 0.28 },
  { start: 0.1, end: 0.56 },
  { start: 0.34, end: 0.78 },
  { start: 0.56, end: 0.92 },
  { start: 0.74, end: 1.0 },
];

export type RuinLayerProgress = readonly [number, number, number, number, number];

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function normalizeRoutePath(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) return '/';
  try {
    const pathname = new URL(trimmed, 'https://local.invalid').pathname;
    return pathname.endsWith('/') ? pathname : `${pathname}/`;
  } catch {
    return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  }
}

export function getStudyLoaderPercent(ratio: number, done: boolean): number {
  const clamped = clamp01(ratio);
  if (done) {
    return clamped >= 0.996 ? 100 : Math.min(99, Math.round(clamped * 100));
  }
  return Math.min(Math.round(clamped * 100), 95);
}

export function getStudyLoaderLabel(ratio: number, done: boolean): string {
  const clamped = clamp01(ratio);
  if (done && getStudyLoaderPercent(clamped, true) === 100) {
    return STUDY_LOADER_DONE_LABEL;
  }
  let label = STUDY_LOADER_STAGES[0].label;
  for (const step of STUDY_LOADER_STAGES) {
    if (clamped >= step.minRatio) {
      label = step.label;
    }
  }
  return label;
}

/**
 * 门户（基地星系 / 斯隆长城）跃迁至站内页面时的纯中文叙事标签：
 * - 目标为书房首页 `/` 时完全复用书房七段叙事文案
 * - 目标为分类/画廊/游戏/标签/关于页时展示简洁目的地文案，尾段衔接「快好了 → 再等等 → 准备完毕」
 */
export function getPortalLoaderLabel(
  ratio: number,
  done: boolean,
  href: string,
  destinationTitle: string,
): string {
  if (normalizeRoutePath(href) === '/') {
    return getStudyLoaderLabel(ratio, done);
  }
  const clamped = clamp01(ratio);
  if (done && getStudyLoaderPercent(clamped, true) === 100) {
    return STUDY_LOADER_DONE_LABEL;
  }
  if (clamped >= 0.88) return '再等等';
  if (clamped >= 0.72) return '快好了';
  return destinationTitle.trim() || '正在前往页面';
}

export function getRuinLayerProgress(ratio: number): RuinLayerProgress {
  const clamped = clamp01(ratio);
  const phases = RUIN_LAYER_RANGES.map(({ start, end }) => {
    if (clamped <= start) return 0;
    if (clamped >= end) return 1;
    const local = (clamped - start) / (end - start);
    return easeOutCubic(local);
  });
  return [phases[0], phases[1], phases[2], phases[3], phases[4]];
}
