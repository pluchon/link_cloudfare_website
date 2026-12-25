export const PELICAN_ZONE_SLUGS = [
  'beach',
  'flower',
  'sakura',
  'balloon',
  'pine',
  'creek',
  'autumn',
  'desert',
  'palm',
  'lighthouse',
  'neon',
  'cave',
  'aurora',
  'dawn',
  'cloudbridge',
  'canyon',
] as const;

export type ZoneSlug = (typeof PELICAN_ZONE_SLUGS)[number];

export const ROAD_SURFACES = ['ground', 'bridge', 'tunnel', 'launch'] as const;
export type RoadSurface = (typeof ROAD_SURFACES)[number];

export const BRANCH_SIDES = ['left', 'right'] as const;
export type BranchSide = (typeof BRANCH_SIDES)[number];

export const DAY_PHASES = ['dawn', 'day', 'sunset', 'night', 'cave'] as const;
export type DayPhase = (typeof DAY_PHASES)[number];

export const GLIDE_FEATURE_KINDS = ['ramp', 'updraft', 'ring_arc'] as const;
export type GlideFeatureKind = (typeof GLIDE_FEATURE_KINDS)[number];

export const WATERWAY_KINDS = ['glacial_lake', 'waterfall', 'river'] as const;
export type WaterwayKind = (typeof WATERWAY_KINDS)[number];

export type Vec2Tuple = readonly [number, number];
export type Vec3Tuple = readonly [number, number, number];
export type Vec4Tuple = readonly [number, number, number, number];

export interface SplineSample {
  readonly s: number;
  readonly pos: Vec3Tuple;
  readonly tan: Vec3Tuple;
  readonly up: Vec3Tuple;
  readonly width: number;
  readonly zone: ZoneSlug;
  readonly surface: RoadSurface;
}

export type RouteTopology = 'loop' | 'expedition';

export interface MainLoopSpline {
  readonly id: 'main';
  readonly closed: boolean;
  readonly totalLength: number;
  readonly sampleStep: number;
  readonly samples: readonly SplineSample[];
}

export interface BranchSpline {
  readonly id: string;
  readonly parent: string;
  readonly forkS: number;
  readonly mergeS: number;
  readonly side: BranchSide;
  readonly totalLength: number;
  /** True for open island-exit spurs (e.g. Cross-Sea Bridge approach) that do not loop back to parent. */
  readonly exitOnly?: boolean;
  readonly samples: readonly SplineSample[];
}

export interface RouteZone {
  readonly index: number;
  readonly slug: ZoneSlug;
  readonly name: string;
  readonly startS: number;
  readonly endS: number;
  readonly spawnS: number;
  readonly blendMeters: number;
  readonly roadWidth: number;
  readonly dayPhase: DayPhase;
  readonly asymmetricProfile: string;
}

export interface GlideFeature {
  readonly id: string;
  readonly branchId: string;
  readonly s: number;
  readonly kind: GlideFeatureKind;
  readonly pos: Vec3Tuple;
  readonly radius: number;
  readonly lift: number;
}

export interface Waterway {
  readonly id: string;
  readonly kind: WaterwayKind;
  readonly points: readonly Vec4Tuple[];
}

export interface Overpass {
  readonly id: string;
  readonly upperBranch: string;
  readonly upperS: number;
  readonly lowerBranch: string;
  readonly lowerS: number;
  readonly clearanceY: number;
  readonly minRequiredY: number;
}

export interface RouteSplinesData {
  readonly version: 1;
  readonly topology?: RouteTopology;
  readonly islandSpanMeters: Vec2Tuple;
  readonly mainLoop: MainLoopSpline;
  readonly branches: readonly BranchSpline[];
  readonly zones: readonly RouteZone[];
  readonly glideFeatures: readonly GlideFeature[];
  readonly waterways: readonly Waterway[];
  readonly overpasses: readonly Overpass[];
}

export class RouteSplinesValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RouteSplinesValidationError';
  }
}

const ZONE_SLUG_SET: ReadonlySet<string> = new Set(PELICAN_ZONE_SLUGS);
const SURFACE_SET: ReadonlySet<string> = new Set(ROAD_SURFACES);
const BRANCH_SIDE_SET: ReadonlySet<string> = new Set(BRANCH_SIDES);
const DAY_PHASE_SET: ReadonlySet<string> = new Set(DAY_PHASES);
const GLIDE_KIND_SET: ReadonlySet<string> = new Set(GLIDE_FEATURE_KINDS);
const WATERWAY_KIND_SET: ReadonlySet<string> = new Set(WATERWAY_KINDS);

const BOUNDARY_EPS = 1e-2;
const VEC_EPS = 1e-6;
const MAX_BRANCH_ENDPOINT_GAP = 0.5;

function fail(path: string, reason: string): never {
  throw new RouteSplinesValidationError(`Invalid route_splines at "${path}": ${reason}`);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(path, 'expected plain object');
  }
  return value as Record<string, unknown>;
}

function asFiniteNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(path, 'expected finite number');
  }
  return value;
}

function asPositiveNumber(value: unknown, path: string): number {
  const n = asFiniteNumber(value, path);
  if (n <= 0) fail(path, `expected positive number, got ${n}`);
  return n;
}

function asNonNegativeNumber(value: unknown, path: string): number {
  const n = asFiniteNumber(value, path);
  if (n < 0) fail(path, `expected non-negative number, got ${n}`);
  return n;
}

function asNonEmptyString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(path, 'expected non-empty string');
  }
  return value;
}

function asVec2(value: unknown, path: string): Vec2Tuple {
  if (!Array.isArray(value) || value.length !== 2) {
    fail(path, 'expected 2-element numeric tuple');
  }
  return [asFiniteNumber(value[0], `${path}[0]`), asFiniteNumber(value[1], `${path}[1]`)];
}

function asVec3(value: unknown, path: string): Vec3Tuple {
  if (!Array.isArray(value) || value.length !== 3) {
    fail(path, 'expected 3-element numeric tuple');
  }
  return [
    asFiniteNumber(value[0], `${path}[0]`),
    asFiniteNumber(value[1], `${path}[1]`),
    asFiniteNumber(value[2], `${path}[2]`),
  ];
}

function asNonZeroVec3(value: unknown, path: string): Vec3Tuple {
  const vec = asVec3(value, path);
  const len = Math.hypot(vec[0], vec[1], vec[2]);
  if (len <= VEC_EPS) {
    fail(path, 'expected non-zero 3D vector');
  }
  return vec;
}

function asWaterwayPoint(value: unknown, path: string): Vec4Tuple {
  if (!Array.isArray(value) || value.length !== 4) {
    fail(path, 'expected [x, y, z, width] 4-element tuple');
  }
  return [
    asFiniteNumber(value[0], `${path}[0]`),
    asFiniteNumber(value[1], `${path}[1]`),
    asFiniteNumber(value[2], `${path}[2]`),
    asPositiveNumber(value[3], `${path}[3]`),
  ];
}

export function isZoneSlug(value: unknown): value is ZoneSlug {
  return typeof value === 'string' && ZONE_SLUG_SET.has(value);
}

function parseZoneSlug(value: unknown, path: string): ZoneSlug {
  if (!isZoneSlug(value)) {
    fail(path, `unknown zone slug "${String(value)}"`);
  }
  return value;
}

function parseSurface(value: unknown, path: string): RoadSurface {
  if (typeof value !== 'string' || !SURFACE_SET.has(value)) {
    fail(path, `invalid road surface "${String(value)}"`);
  }
  return value as RoadSurface;
}

function parseSample(raw: unknown, path: string, maxLength: number): SplineSample {
  const obj = asRecord(raw, path);
  const s = asNonNegativeNumber(obj.s, `${path}.s`);
  if (s > maxLength + BOUNDARY_EPS) {
    fail(`${path}.s`, `sample s (${s}) exceeds totalLength (${maxLength})`);
  }
  const pos = asVec3(obj.pos, `${path}.pos`);
  const tan = asNonZeroVec3(obj.tan, `${path}.tan`);
  const up = asNonZeroVec3(obj.up, `${path}.up`);
  const width = asPositiveNumber(obj.width, `${path}.width`);
  const zone = parseZoneSlug(obj.zone, `${path}.zone`);
  const surface = parseSurface(obj.surface, `${path}.surface`);
  return { s, pos, tan, up, width, zone, surface };
}

function parseSamples(
  raw: unknown,
  path: string,
  minCount: number,
  maxLength: number,
): readonly SplineSample[] {
  if (!Array.isArray(raw) || raw.length < minCount) {
    fail(path, `expected array with at least ${minCount} samples`);
  }
  const samples: SplineSample[] = [];
  let prevS = -Infinity;
  for (let i = 0; i < raw.length; i += 1) {
    const sample = parseSample(raw[i], `${path}[${i}]`, maxLength);
    if (sample.s <= prevS) {
      fail(`${path}[${i}].s`, `samples must be strictly increasing (${sample.s} <= ${prevS})`);
    }
    prevS = sample.s;
    samples.push(sample);
  }
  const firstSample = samples[0];
  if (firstSample && firstSample.s > BOUNDARY_EPS) {
    fail(`${path}[0].s`, `first sample must start at s = 0, got ${firstSample.s}`);
  }
  return samples;
}

function sampleTrackPosAt(
  samples: readonly SplineSample[],
  totalLength: number,
  closed: boolean,
  sQuery: number,
): Vec3Tuple {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) return [0, 0, 0];

  let s = sQuery;
  if (closed) {
    const wrapped = ((sQuery % totalLength) + totalLength) % totalLength;
    s = wrapped >= totalLength ? 0 : wrapped;
    if (s >= last.s && last.s < totalLength - VEC_EPS) {
      const segLen = totalLength - last.s;
      const t = segLen > VEC_EPS ? (s - last.s) / segLen : 0;
      return [
        last.pos[0] + (first.pos[0] - last.pos[0]) * t,
        last.pos[1] + (first.pos[1] - last.pos[1]) * t,
        last.pos[2] + (first.pos[2] - last.pos[2]) * t,
      ];
    }
  } else {
    s = Math.max(0, Math.min(totalLength, sQuery));
  }

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    const midSample = samples[mid];
    if (midSample && midSample.s <= s) lo = mid;
    else hi = mid;
  }
  const a = samples[lo] ?? first;
  const b = samples[lo + 1] ?? last;
  const segLen = b.s - a.s;
  const t = segLen > VEC_EPS ? Math.max(0, Math.min(1, (s - a.s) / segLen)) : 0;
  return [
    a.pos[0] + (b.pos[0] - a.pos[0]) * t,
    a.pos[1] + (b.pos[1] - a.pos[1]) * t,
    a.pos[2] + (b.pos[2] - a.pos[2]) * t,
  ];
}

function parseMainLoop(raw: unknown, topology: RouteTopology): MainLoopSpline {
  const obj = asRecord(raw, 'mainLoop');
  if (obj.id !== 'main') {
    fail('mainLoop.id', `expected "main", got "${String(obj.id)}"`);
  }
  const expectClosed = topology === 'loop';
  if (obj.closed !== expectClosed) {
    fail(
      'mainLoop.closed',
      `mainLoop.closed must be ${String(expectClosed)} for topology="${topology}"`,
    );
  }
  const totalLength = asPositiveNumber(obj.totalLength, 'mainLoop.totalLength');
  const sampleStep = asPositiveNumber(obj.sampleStep, 'mainLoop.sampleStep');
  const samples = parseSamples(obj.samples, 'mainLoop.samples', 3, totalLength);
  const lastSample = samples[samples.length - 1];
  if (lastSample && totalLength - lastSample.s > sampleStep * 1.5 + BOUNDARY_EPS) {
    fail(
      'mainLoop.samples',
      `last sample s (${lastSample.s}) leaves closing gap > 1.5 * sampleStep (${sampleStep * 1.5}) before totalLength (${totalLength})`,
    );
  }
  return {
    id: 'main',
    closed: expectClosed,
    totalLength,
    sampleStep,
    samples,
  };
}

function parseBranches(raw: unknown, mainLoop: MainLoopSpline): readonly BranchSpline[] {
  if (!Array.isArray(raw)) {
    fail('branches', 'expected array');
  }
  const branches: BranchSpline[] = [];
  const trackMap = new Map<
    string,
    {
      readonly samples: readonly SplineSample[];
      readonly totalLength: number;
      readonly closed: boolean;
    }
  >();
  trackMap.set('main', {
    samples: mainLoop.samples,
    totalLength: mainLoop.totalLength,
    closed: mainLoop.closed,
  });
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const path = `branches[${i}]`;
    const obj = asRecord(raw[i], path);
    const id = asNonEmptyString(obj.id, `${path}.id`);
    if (id === 'main') {
      fail(`${path}.id`, 'branch id cannot be "main"');
    }
    if (seenIds.has(id)) {
      fail(`${path}.id`, `duplicate branch id "${id}"`);
    }
    seenIds.add(id);

    const parent = asNonEmptyString(obj.parent, `${path}.parent`);
    const parentTrack = trackMap.get(parent);
    if (!parentTrack) {
      fail(
        `${path}.parent`,
        `unknown parent track "${parent}" (must be "main" or an earlier branch)`,
      );
    }
    const parentLength = parentTrack.totalLength;
    const forkS = asNonNegativeNumber(obj.forkS, `${path}.forkS`);
    const mergeS = asNonNegativeNumber(obj.mergeS, `${path}.mergeS`);
    if (forkS > parentLength + BOUNDARY_EPS) {
      fail(
        `${path}.forkS`,
        `forkS (${forkS}) exceeds parent "${parent}" totalLength (${parentLength})`,
      );
    }
    if (mergeS > parentLength + BOUNDARY_EPS) {
      fail(
        `${path}.mergeS`,
        `mergeS (${mergeS}) exceeds parent "${parent}" totalLength (${parentLength})`,
      );
    }
    if (Math.abs(forkS - mergeS) <= BOUNDARY_EPS) {
      fail(path, `forkS (${forkS}) and mergeS (${mergeS}) must not coincide`);
    }
    if (typeof obj.side !== 'string' || !BRANCH_SIDE_SET.has(obj.side)) {
      fail(`${path}.side`, `expected "left" or "right", got "${String(obj.side)}"`);
    }
    const side = obj.side as BranchSide;
    const totalLength = asPositiveNumber(obj.totalLength, `${path}.totalLength`);
    const samples = parseSamples(obj.samples, `${path}.samples`, 2, totalLength);
    const firstSample = samples[0];
    const lastSample = samples[samples.length - 1];
    if (lastSample && Math.abs(totalLength - lastSample.s) > BOUNDARY_EPS) {
      fail(
        `${path}.samples`,
        `last branch sample s (${lastSample.s}) must reach totalLength (${totalLength})`,
      );
    }
    if (firstSample) {
      const forkPos = sampleTrackPosAt(
        parentTrack.samples,
        parentLength,
        parentTrack.closed,
        forkS,
      );
      const forkGap = Math.hypot(
        firstSample.pos[0] - forkPos[0],
        firstSample.pos[1] - forkPos[1],
        firstSample.pos[2] - forkPos[2],
      );
      if (forkGap > MAX_BRANCH_ENDPOINT_GAP) {
        fail(
          `${path}.samples[0].pos`,
          `branch "${id}" start is ${forkGap.toFixed(3)}m from "${parent}" at forkS=${forkS} (max ${MAX_BRANCH_ENDPOINT_GAP}m)`,
        );
      }
    }
    const exitOnly = obj.exitOnly === true;
    if (lastSample && !exitOnly) {
      const mergePos = sampleTrackPosAt(
        parentTrack.samples,
        parentLength,
        parentTrack.closed,
        mergeS,
      );
      const mergeGap = Math.hypot(
        lastSample.pos[0] - mergePos[0],
        lastSample.pos[1] - mergePos[1],
        lastSample.pos[2] - mergePos[2],
      );
      if (mergeGap > MAX_BRANCH_ENDPOINT_GAP) {
        fail(
          `${path}.samples[${samples.length - 1}].pos`,
          `branch "${id}" end is ${mergeGap.toFixed(3)}m from "${parent}" at mergeS=${mergeS} (max ${MAX_BRANCH_ENDPOINT_GAP}m)`,
        );
      }
    }
    const parsedBranch: BranchSpline = {
      id,
      parent,
      forkS,
      mergeS,
      side,
      totalLength,
      ...(exitOnly ? { exitOnly: true } : {}),
      samples,
    };
    branches.push(parsedBranch);
    trackMap.set(id, { samples, totalLength, closed: false });
  }
  return branches;
}

function parseZones(
  raw: unknown,
  mainLength: number,
  topology: RouteTopology,
): readonly RouteZone[] {
  if (!Array.isArray(raw)) {
    fail('zones', 'expected array');
  }
  if (topology === 'loop' && raw.length !== PELICAN_ZONE_SLUGS.length) {
    fail('zones', `expected exactly ${PELICAN_ZONE_SLUGS.length} zones, got ${raw.length}`);
  }
  if (topology === 'expedition' && raw.length < 2) {
    fail('zones', `expected at least 2 zones for expedition topology, got ${raw.length}`);
  }
  const zones: RouteZone[] = [];
  const seenSlugs = new Set<ZoneSlug>();
  for (let i = 0; i < raw.length; i += 1) {
    const path = `zones[${i}]`;
    const obj = asRecord(raw[i], path);
    const index = asNonNegativeNumber(obj.index, `${path}.index`);
    if (!Number.isInteger(index) || index !== i) {
      fail(`${path}.index`, `expected contiguous zone index ${i}, got ${index}`);
    }
    const slug = parseZoneSlug(obj.slug, `${path}.slug`);
    if (topology === 'loop') {
      const expectedSlug = PELICAN_ZONE_SLUGS[i];
      if (slug !== expectedSlug) {
        fail(`${path}.slug`, `expected 24h-order zone slug "${expectedSlug}", got "${slug}"`);
      }
    }
    if (seenSlugs.has(slug)) {
      fail(`${path}.slug`, `duplicate zone slug "${slug}"`);
    }
    seenSlugs.add(slug);

    const name = asNonEmptyString(obj.name, `${path}.name`);
    const startS = asNonNegativeNumber(obj.startS, `${path}.startS`);
    const endS = asPositiveNumber(obj.endS, `${path}.endS`);
    if (endS <= startS) {
      fail(path, `endS (${endS}) must be greater than startS (${startS})`);
    }
    if (endS > mainLength + BOUNDARY_EPS) {
      fail(`${path}.endS`, `endS (${endS}) exceeds mainLoop.totalLength (${mainLength})`);
    }
    const spawnS = asNonNegativeNumber(obj.spawnS, `${path}.spawnS`);
    if (spawnS < startS - BOUNDARY_EPS || spawnS > endS + BOUNDARY_EPS) {
      fail(`${path}.spawnS`, `spawnS (${spawnS}) must lie within [${startS}, ${endS}]`);
    }
    const blendMeters = asNonNegativeNumber(obj.blendMeters, `${path}.blendMeters`);
    const roadWidth = asPositiveNumber(obj.roadWidth, `${path}.roadWidth`);
    if (typeof obj.dayPhase !== 'string' || !DAY_PHASE_SET.has(obj.dayPhase)) {
      fail(`${path}.dayPhase`, `invalid dayPhase "${String(obj.dayPhase)}"`);
    }
    const dayPhase = obj.dayPhase as DayPhase;
    const asymmetricProfile = asNonEmptyString(obj.asymmetricProfile, `${path}.asymmetricProfile`);

    if (i === 0 && startS > BOUNDARY_EPS) {
      fail(`${path}.startS`, `first zone must start at 0, got ${startS}`);
    }
    const prevZone = zones[i - 1];
    if (prevZone && Math.abs(startS - prevZone.endS) > BOUNDARY_EPS) {
      fail(
        `${path}.startS`,
        `zone gap/overlap between "${prevZone.slug}" endS=${prevZone.endS} and "${slug}" startS=${startS}`,
      );
    }

    zones.push({
      index,
      slug,
      name,
      startS,
      endS,
      spawnS,
      blendMeters,
      roadWidth,
      dayPhase,
      asymmetricProfile,
    });
  }

  const lastZone = zones[zones.length - 1];
  if (lastZone && Math.abs(lastZone.endS - mainLength) > BOUNDARY_EPS) {
    fail(
      `zones[${zones.length - 1}].endS`,
      `last zone endS (${lastZone.endS}) must match mainLoop.totalLength (${mainLength})`,
    );
  }

  if (topology === 'loop') {
    for (const requiredSlug of PELICAN_ZONE_SLUGS) {
      if (!seenSlugs.has(requiredSlug)) {
        fail('zones', `missing required zone slug "${requiredSlug}"`);
      }
    }
  }

  return zones;
}

function parseGlideFeatures(
  raw: unknown,
  branchLengths: ReadonlyMap<string, number>,
): readonly GlideFeature[] {
  if (!Array.isArray(raw)) {
    fail('glideFeatures', 'expected array');
  }
  const features: GlideFeature[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const path = `glideFeatures[${i}]`;
    const obj = asRecord(raw[i], path);
    const id = asNonEmptyString(obj.id, `${path}.id`);
    if (seenIds.has(id)) {
      fail(`${path}.id`, `duplicate glideFeature id "${id}"`);
    }
    seenIds.add(id);

    const branchId = asNonEmptyString(obj.branchId, `${path}.branchId`);
    const maxLen = branchLengths.get(branchId);
    if (maxLen === undefined) {
      fail(`${path}.branchId`, `unknown branch "${branchId}"`);
    }
    const s = asNonNegativeNumber(obj.s, `${path}.s`);
    if (s > maxLen + BOUNDARY_EPS) {
      fail(`${path}.s`, `s (${s}) exceeds branch "${branchId}" length (${maxLen})`);
    }
    if (typeof obj.kind !== 'string' || !GLIDE_KIND_SET.has(obj.kind)) {
      fail(`${path}.kind`, `invalid glide feature kind "${String(obj.kind)}"`);
    }
    const kind = obj.kind as GlideFeatureKind;
    const pos = asVec3(obj.pos, `${path}.pos`);
    const radius = asPositiveNumber(obj.radius, `${path}.radius`);
    const lift = asNonNegativeNumber(obj.lift, `${path}.lift`);
    features.push({ id, branchId, s, kind, pos, radius, lift });
  }
  return features;
}

function parseWaterways(raw: unknown): readonly Waterway[] {
  if (!Array.isArray(raw)) {
    fail('waterways', 'expected array');
  }
  const waterways: Waterway[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const path = `waterways[${i}]`;
    const obj = asRecord(raw[i], path);
    const id = asNonEmptyString(obj.id, `${path}.id`);
    if (seenIds.has(id)) {
      fail(`${path}.id`, `duplicate waterway id "${id}"`);
    }
    seenIds.add(id);

    if (typeof obj.kind !== 'string' || !WATERWAY_KIND_SET.has(obj.kind)) {
      fail(`${path}.kind`, `invalid waterway kind "${String(obj.kind)}"`);
    }
    const kind = obj.kind as WaterwayKind;
    if (!Array.isArray(obj.points) || obj.points.length === 0) {
      fail(`${path}.points`, 'expected non-empty array of [x, y, z, width] points');
    }
    const points: Vec4Tuple[] = [];
    for (let j = 0; j < obj.points.length; j += 1) {
      points.push(asWaterwayPoint(obj.points[j], `${path}.points[${j}]`));
    }
    waterways.push({ id, kind, points });
  }
  return waterways;
}

function parseOverpasses(
  raw: unknown,
  branchLengths: ReadonlyMap<string, number>,
): readonly Overpass[] {
  if (!Array.isArray(raw)) {
    fail('overpasses', 'expected array');
  }
  const overpasses: Overpass[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const path = `overpasses[${i}]`;
    const obj = asRecord(raw[i], path);
    const id = asNonEmptyString(obj.id, `${path}.id`);
    if (seenIds.has(id)) {
      fail(`${path}.id`, `duplicate overpass id "${id}"`);
    }
    seenIds.add(id);

    const upperBranch = asNonEmptyString(obj.upperBranch, `${path}.upperBranch`);
    const upperLen = branchLengths.get(upperBranch);
    if (upperLen === undefined) {
      fail(`${path}.upperBranch`, `unknown branch "${upperBranch}"`);
    }
    const upperS = asNonNegativeNumber(obj.upperS, `${path}.upperS`);
    if (upperS > upperLen + BOUNDARY_EPS) {
      fail(`${path}.upperS`, `upperS (${upperS}) exceeds branch "${upperBranch}" length`);
    }

    const lowerBranch = asNonEmptyString(obj.lowerBranch, `${path}.lowerBranch`);
    const lowerLen = branchLengths.get(lowerBranch);
    if (lowerLen === undefined) {
      fail(`${path}.lowerBranch`, `unknown branch "${lowerBranch}"`);
    }
    const lowerS = asNonNegativeNumber(obj.lowerS, `${path}.lowerS`);
    if (lowerS > lowerLen + BOUNDARY_EPS) {
      fail(`${path}.lowerS`, `lowerS (${lowerS}) exceeds branch "${lowerBranch}" length`);
    }

    const clearanceY = asPositiveNumber(obj.clearanceY, `${path}.clearanceY`);
    const minRequiredY = asPositiveNumber(obj.minRequiredY, `${path}.minRequiredY`);
    if (clearanceY < minRequiredY) {
      fail(
        `${path}.clearanceY`,
        `overpass "${id}" clearanceY (${clearanceY}m) is below minRequiredY (${minRequiredY}m)`,
      );
    }

    overpasses.push({
      id,
      upperBranch,
      upperS,
      lowerBranch,
      lowerS,
      clearanceY,
      minRequiredY,
    });
  }
  return overpasses;
}

export function parseRouteSplines(raw: unknown): RouteSplinesData {
  const root = asRecord(raw, 'root');
  if (root.version !== 1) {
    fail('version', `expected schema version 1, got ${String(root.version)}`);
  }

  const span = asVec2(root.islandSpanMeters, 'islandSpanMeters');
  if (span[0] <= 0 || span[1] <= 0) {
    fail('islandSpanMeters', `expected positive [widthX, depthZ], got [${span[0]}, ${span[1]}]`);
  }

  const rawTopology = root.topology;
  if (rawTopology !== undefined && rawTopology !== 'loop' && rawTopology !== 'expedition') {
    fail('topology', `expected "loop" or "expedition", got "${String(rawTopology)}"`);
  }
  const topology: RouteTopology = rawTopology ?? 'loop';

  const mainLoop = parseMainLoop(root.mainLoop, topology);
  const branches = parseBranches(root.branches, mainLoop);
  const branchLengths = new Map<string, number>([['main', mainLoop.totalLength]]);
  for (const branch of branches) {
    branchLengths.set(branch.id, branch.totalLength);
  }

  const zones = parseZones(root.zones, mainLoop.totalLength, topology);
  const glideFeatures = parseGlideFeatures(root.glideFeatures, branchLengths);
  const waterways = parseWaterways(root.waterways);
  const overpasses = parseOverpasses(root.overpasses, branchLengths);

  return {
    version: 1,
    ...(rawTopology ? { topology } : {}),
    islandSpanMeters: span,
    mainLoop,
    branches,
    zones,
    glideFeatures,
    waterways,
    overpasses,
  };
}
