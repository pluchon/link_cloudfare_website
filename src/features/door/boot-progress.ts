export const DOOR_BOOT_STAGES: ReadonlyArray<{ minRatio: number; label: string }> = [
  { minRatio: 0, label: '正在校准深空坐标' },
  { minRatio: 0.22, label: '正在展开天球星图' },
  { minRatio: 0.46, label: '正在勾勒黄金星盘' },
  { minRatio: 0.68, label: '正在锁定视界方位' },
  { minRatio: 0.86, label: '正在接入斯隆长城' },
  { minRatio: 1, label: '观测甲板就绪' },
];

export function getDoorBootPercent(ratio: number, done: boolean): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  if (!done) return Math.min(Math.round(clamped * 100), 95);
  return clamped >= 0.996 ? 100 : Math.min(Math.round(clamped * 100), 99);
}

export function getDoorBootLabel(ratio: number, done: boolean): string {
  const pct = getDoorBootPercent(ratio, done);
  if (pct >= 100) return DOOR_BOOT_STAGES[DOOR_BOOT_STAGES.length - 1].label;
  const clamped = Math.max(0, Math.min(0.99, Number.isFinite(ratio) ? ratio : 0));
  let label = DOOR_BOOT_STAGES[0].label;
  for (let i = 0; i < DOOR_BOOT_STAGES.length - 1; i++) {
    if (clamped >= DOOR_BOOT_STAGES[i].minRatio) {
      label = DOOR_BOOT_STAGES[i].label;
    }
  }
  return label;
}

function phase(ratio: number, start: number, end: number): number {
  if (ratio <= start) return 0;
  if (ratio >= end) return 1;
  const t = (ratio - start) / (end - start);
  return 1 - (1 - t) ** 2;
}

export function getDoorAtlasLayerProgress(
  ratio: number,
): readonly [number, number, number, number, number] {
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return [
    phase(r, 0.0, 0.3),
    phase(r, 0.12, 0.58),
    phase(r, 0.32, 0.78),
    phase(r, 0.52, 0.92),
    phase(r, 0.72, 1.0),
  ];
}
