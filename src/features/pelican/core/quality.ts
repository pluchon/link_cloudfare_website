interface QualityTier {
  readonly ratio: number;
  readonly shadows: boolean;
  readonly bloom: boolean;
}

export const DESKTOP_QUALITY_TIERS: readonly QualityTier[] = [
  { ratio: 1.5, shadows: true, bloom: true },
  { ratio: 1.0, shadows: true, bloom: true },
  { ratio: 1.0, shadows: false, bloom: false },
  { ratio: 0.75, shadows: false, bloom: false },
];

export const MOBILE_QUALITY_TIERS: readonly QualityTier[] = [
  { ratio: 1.15, shadows: true, bloom: false },
  { ratio: 1.0, shadows: false, bloom: false },
  { ratio: 0.8, shadows: false, bloom: false },
];
