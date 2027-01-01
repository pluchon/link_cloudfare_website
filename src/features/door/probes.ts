import type { ContentKind } from '@/lib/content';
import type { Orbit } from './orbits';

const definitions = {
  project: { tint: '#ffc070', trajectory: { a: 13, e: 0.12, inc: 0, node: 0, peri: 40, m0: 0.5 } },
  tool: { tint: '#8fd4ff', trajectory: { a: 18, e: 0.08, inc: 0, node: 0, peri: 120, m0: 2.0 } },
  explore: { tint: '#c8a0ff', trajectory: { a: 24, e: 0.16, inc: 0, node: 0, peri: 200, m0: 3.6 } },
  daily: { tint: '#9fe6b0', trajectory: { a: 30, e: 0.1, inc: 0, node: 0, peri: 300, m0: 5.0 } },
  xiaomeng: { tint: '#ffa6c9', trajectory: { a: 37, e: 0.18, inc: 0, node: 0, peri: 60, m0: 1.2 } },
} satisfies Record<ContentKind, { tint: string; trajectory: Orbit }>;
export const probeKeys = Object.keys(definitions) as ContentKind[];
export const PROBE_ORBITS = probeKeys.map((key) => definitions[key].trajectory);
export const PROBE_BEACONS = probeKeys.map((key) =>
  Number.parseInt(definitions[key].tint.slice(1), 16),
);
export const probeMeta = Object.fromEntries(
  probeKeys.map((key) => {
    const {
      tint,
      trajectory: { a, e },
    } = definitions[key];
    return [key, { tint, orbit: `${a} Rs · e ${e.toFixed(2)}` }];
  }),
);
