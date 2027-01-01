import {
  type DayPhase,
  parseRouteSplines,
  type RouteSplinesData,
  type SplineSample,
  type ZoneSlug,
} from './spline-schema';

const ZONE_META: ReadonlyArray<{ slug: ZoneSlug; name: string; dayPhase: DayPhase }> = [
  { slug: 'beach', name: '海滨晨光', dayPhase: 'dawn' },
  { slug: 'flower', name: '花田风车', dayPhase: 'day' },
  { slug: 'sakura', name: '樱花大道', dayPhase: 'day' },
  { slug: 'balloon', name: '气球之丘', dayPhase: 'day' },
  { slug: 'pine', name: '松林小屋', dayPhase: 'day' },
  { slug: 'creek', name: '溪谷飞瀑', dayPhase: 'day' },
  { slug: 'autumn', name: '秋日山谷', dayPhase: 'day' },
  { slug: 'desert', name: '沙漠峡谷', dayPhase: 'day' },
  { slug: 'palm', name: '棕榈晚霞', dayPhase: 'sunset' },
  { slug: 'lighthouse', name: '灯塔夜海', dayPhase: 'night' },
  { slug: 'neon', name: '霓虹都市', dayPhase: 'night' },
  { slug: 'cave', name: '水晶洞穴', dayPhase: 'cave' },
  { slug: 'aurora', name: '极光雪原', dayPhase: 'night' },
  { slug: 'dawn', name: '雪山黎明', dayPhase: 'dawn' },
  { slug: 'cloudbridge', name: '云海断桥', dayPhase: 'day' },
  { slug: 'canyon', name: '高山峡谷', dayPhase: 'day' },
];

/**
 * Build a deterministic, geometrically smooth 16-zone closed figure-8 island fixture.
 * Lower overpass deck crosses (0, 0, 0) at s = 1200 (zone 4),
 * upper overpass deck crosses (0, 18, 0) at s = 3600 (zone 12).
 */
export function buildFigureEightFixture(includeClosingSample = false): RouteSplinesData {
  const zoneLen = 300;
  const totalLength = zoneLen * 16; // 4800m
  const sampleStep = 10;
  const count = totalLength / sampleStep;

  // Lemniscate curve centered on (x=0, z=0) with phase offset so crossings occur at
  // s=1200 (phi=0, lower deck y=0) and s=3600 (phi=pi, upper deck y=18).
  const radius = 380;
  const evalPos = (s: number): [number, number, number] => {
    const phi = (2 * Math.PI * (s - 1200)) / totalLength;
    const x = radius * Math.sin(phi);
    const z = 0.6 * radius * Math.sin(2 * phi);
    const y = 9 * (1 - Math.cos(phi)); // y=0 at phi=0 (s=1200), y=18 at phi=pi (s=3600)
    return [x, y, z];
  };

  const evalTan = (s: number): [number, number, number] => {
    const eps = 0.05;
    const p0 = evalPos(s - eps);
    const p1 = evalPos(s + eps);
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz);
    return [dx / len, dy / len, dz / len];
  };

  const samples: SplineSample[] = [];
  const sampleCount = includeClosingSample ? count + 1 : count;
  for (let i = 0; i < sampleCount; i += 1) {
    const s = i * sampleStep;
    const zoneIndex = Math.min(15, Math.floor((s % totalLength) / zoneLen));
    const meta = ZONE_META[zoneIndex];
    const slug: ZoneSlug = meta ? meta.slug : 'beach';
    const surface = slug === 'cloudbridge' ? 'bridge' : slug === 'cave' ? 'tunnel' : 'ground';
    samples.push({
      s,
      pos: evalPos(s),
      tan: evalTan(s),
      up: [0, 1, 0],
      width: slug === 'beach' || slug === 'flower' ? 11 : 8,
      zone: slug,
      surface,
    });
  }

  // Build a smooth right-side Y-branch from forkS=950 to mergeS=1150 (in balloon zone)
  // and a left-side Y-branch from forkS=2150 to mergeS=2350 (in desert zone).
  const makeBranch = (
    id: string,
    forkS: number,
    mergeS: number,
    side: 'left' | 'right',
    zone: ZoneSlug,
  ) => {
    const branchSpan = mergeS - forkS;
    const branchSteps = 20;
    const sign = side === 'right' ? 1 : -1;
    const branchPositions: Array<[number, number, number]> = [];
    for (let i = 0; i <= branchSteps; i += 1) {
      const u = i / branchSteps;
      const mainS = forkS + u * branchSpan;
      const base = evalPos(mainS);
      const tan = evalTan(mainS);
      // right = normalize(tan x up)
      const rx = -tan[2];
      const rz = tan[0];
      const rLen = Math.hypot(rx, rz) || 1;
      // Smoothstep-like bell (sin^2) has zero lateral slope at fork and merge for C1 tangency
      const bell = Math.sin(Math.PI * u) ** 2;
      const offset = sign * 16 * bell;
      branchPositions.push([
        base[0] + (rx / rLen) * offset,
        base[1] + 2 * bell,
        base[2] + (rz / rLen) * offset,
      ]);
    }
    const branchSamples: SplineSample[] = branchPositions.map((pos, i) => {
      const prev = branchPositions[Math.max(0, i - 1)] ?? pos;
      const next = branchPositions[Math.min(branchSteps, i + 1)] ?? pos;
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const dz = next[2] - prev[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      const u = i / branchSteps;
      return {
        s: u * branchSpan,
        pos,
        tan: [dx / len, dy / len, dz / len],
        up: [0, 1, 0],
        width: 7.5,
        zone,
        surface: 'ground',
      };
    });
    return {
      id,
      parent: 'main' as const,
      forkS,
      mergeS,
      side,
      totalLength: branchSpan,
      samples: branchSamples,
    };
  };

  const zones = ZONE_META.map((meta, index) => ({
    index,
    slug: meta.slug,
    name: meta.name,
    startS: index * zoneLen,
    endS: (index + 1) * zoneLen,
    spawnS: index * zoneLen + 40,
    blendMeters: 60,
    roadWidth: meta.slug === 'beach' || meta.slug === 'flower' ? 11 : 8,
    dayPhase: meta.dayPhase,
    asymmetricProfile: meta.slug === 'creek' ? 'river-left-cliff-right' : 'balanced',
  }));

  return parseRouteSplines({
    version: 1,
    islandSpanMeters: [1350, 1280],
    mainLoop: {
      id: 'main',
      closed: true,
      totalLength,
      sampleStep,
      samples,
    },
    branches: [
      makeBranch('balloon_high', 950, 1150, 'right', 'balloon'),
      makeBranch('desert_arch', 2150, 2350, 'left', 'desert'),
    ],
    zones,
    glideFeatures: [
      {
        id: 'cloudbridge_ramp_1',
        branchId: 'main',
        s: 4250,
        kind: 'ramp',
        pos: evalPos(4250),
        radius: 6,
        lift: 14,
      },
      {
        id: 'desert_updraft_1',
        branchId: 'desert_arch',
        s: 100,
        kind: 'updraft',
        pos: evalPos(2250),
        radius: 9,
        lift: 11,
      },
    ],
    waterways: [
      {
        id: 'island_river',
        kind: 'river',
        points: [
          [0, 18, 0, 22],
          [120, 8, -40, 18],
          [260, 0, 20, 32],
        ],
      },
    ],
    overpasses: [
      {
        id: 'center_crossing',
        upperBranch: 'main',
        upperS: 3600,
        lowerBranch: 'main',
        lowerS: 1200,
        clearanceY: 18,
        minRequiredY: 12,
      },
    ],
  });
}
