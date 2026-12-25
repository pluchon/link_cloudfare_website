import { describe, expect, it } from 'vitest';
import audioManifest from '../audio/audio.json';
import { blendClimate, CLIMATE_PROFILES, lerpHexColor } from './climate-profiles';
import { CURATED_ISLAND1_START_ZONES, type SplineFrame, SplineGraph } from './spline-graph';
import {
  type DayPhase,
  PELICAN_ZONE_SLUGS,
  parseRouteSplines,
  type RouteSplinesData,
  RouteSplinesValidationError,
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
function buildFigureEightFixture(includeClosingSample = false): RouteSplinesData {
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

describe('parseRouteSplines schema validator', () => {
  it('accepts valid 16-zone closed-loop data with both open-tail and explicit closing sample', () => {
    const openTail = buildFigureEightFixture(false);
    const closedTail = buildFigureEightFixture(true);

    expect(openTail.version).toBe(1);
    expect(openTail.zones).toHaveLength(16);
    expect(closedTail.mainLoop.samples.length).toBe(openTail.mainLoop.samples.length + 1);
  });

  it('rejects unsupported version or non-closed main loop', () => {
    const raw = structuredClone(buildFigureEightFixture()) as unknown as Record<string, unknown>;
    raw.version = 2;
    expect(() => parseRouteSplines(raw)).toThrow(RouteSplinesValidationError);

    const raw2 = structuredClone(buildFigureEightFixture()) as unknown as {
      mainLoop: { closed: boolean };
    };
    raw2.mainLoop.closed = false;
    expect(() => parseRouteSplines(raw2)).toThrow(RouteSplinesValidationError);
  });

  it('rejects missing or unknown zone slugs', () => {
    const raw = structuredClone(buildFigureEightFixture()) as unknown as {
      zones: Array<{ slug: string }>;
    };
    raw.zones.pop();
    expect(() => parseRouteSplines(raw)).toThrow(RouteSplinesValidationError);

    const rawUnknown = structuredClone(buildFigureEightFixture()) as unknown as {
      zones: Array<{ slug: string }>;
    };
    const first = rawUnknown.zones[0];
    if (first) first.slug = 'volcano';
    expect(() => parseRouteSplines(rawUnknown)).toThrow(RouteSplinesValidationError);
  });

  it('rejects non-finite coordinates and invalid overpass clearance', () => {
    const rawNaN = structuredClone(buildFigureEightFixture()) as unknown as {
      mainLoop: { samples: Array<{ pos: [number, number, number] }> };
    };
    const sample = rawNaN.mainLoop.samples[10];
    if (sample) sample.pos[1] = Number.NaN;
    expect(() => parseRouteSplines(rawNaN)).toThrow(RouteSplinesValidationError);

    const rawClearance = structuredClone(buildFigureEightFixture()) as unknown as {
      overpasses: Array<{ clearanceY: number; minRequiredY: number }>;
    };
    const overpass = rawClearance.overpasses[0];
    if (overpass) {
      overpass.clearanceY = 9.5;
      overpass.minRequiredY = 12;
    }
    expect(() => parseRouteSplines(rawClearance)).toThrow(RouteSplinesValidationError);
  });

  it('rejects out-of-order zones, truncated tails, and disconnected branch endpoints', () => {
    // Swapping two zone slugs violates 24h progression order
    const rawSwapped = structuredClone(buildFigureEightFixture()) as unknown as {
      zones: Array<{ slug: string }>;
    };
    const z0 = rawSwapped.zones[0];
    const z1 = rawSwapped.zones[1];
    if (z0 && z1) {
      const tmp = z0.slug;
      z0.slug = z1.slug;
      z1.slug = tmp;
    }
    expect(() => parseRouteSplines(rawSwapped)).toThrow(RouteSplinesValidationError);

    // Truncated mainLoop samples leaving closing gap > 1.5 * sampleStep
    const rawTruncatedMain = structuredClone(buildFigureEightFixture()) as unknown as {
      mainLoop: { samples: unknown[] };
    };
    rawTruncatedMain.mainLoop.samples.splice(-3);
    expect(() => parseRouteSplines(rawTruncatedMain)).toThrow(RouteSplinesValidationError);

    // Branch tail stopping short of branch.totalLength
    const rawShortBranch = structuredClone(buildFigureEightFixture()) as unknown as {
      branches: Array<{ samples: unknown[] }>;
    };
    rawShortBranch.branches[0]?.samples.pop();
    expect(() => parseRouteSplines(rawShortBranch)).toThrow(RouteSplinesValidationError);

    // Branch endpoint detached from main loop at forkS (> 0.5m gap)
    const rawDetachedBranch = structuredClone(buildFigureEightFixture()) as unknown as {
      branches: Array<{ samples: Array<{ pos: [number, number, number] }> }>;
    };
    const startSample = rawDetachedBranch.branches[0]?.samples[0];
    if (startSample) startSample.pos[0] += 2.0;
    expect(() => parseRouteSplines(rawDetachedBranch)).toThrow(RouteSplinesValidationError);
  });

  it('rejects branch fork/merge out of bounds or coinciding', () => {
    const raw = structuredClone(buildFigureEightFixture()) as unknown as {
      branches: Array<{ forkS: number; mergeS: number }>;
    };
    const branch = raw.branches[0];
    if (branch) {
      branch.mergeS = branch.forkS;
    }
    expect(() => parseRouteSplines(raw)).toThrow(RouteSplinesValidationError);

    const rawOob = structuredClone(buildFigureEightFixture()) as unknown as {
      branches: Array<{ forkS: number; mergeS: number }>;
    };
    const branch2 = rawOob.branches[0];
    if (branch2) {
      branch2.mergeS = 99999;
    }
    expect(() => parseRouteSplines(rawOob)).toThrow(RouteSplinesValidationError);
  });
});

describe('SplineGraph closed-loop sampling & wrap-around', () => {
  it('wraps negative, boundary, tiny-epsilon, and multi-lap arc lengths into [0, totalLength)', () => {
    const graph = new SplineGraph(buildFigureEightFixture(false));
    const L = graph.mainLength;

    expect(graph.wrapS(0)).toBe(0);
    expect(graph.wrapS(L)).toBe(0);
    expect(graph.wrapS(L * 3 + 42.5)).toBeCloseTo(42.5, 6);
    expect(graph.wrapS(-10)).toBeCloseTo(L - 10, 6);
    expect(graph.wrapS(-L - 25)).toBeCloseTo(L - 25, 6);
    expect(graph.wrapS(-1e-17)).toBe(0);
    expect(Object.is(graph.wrapS(-0), 0)).toBe(true);
  });

  it('produces smooth orthonormal frames across the closing seam and reuses out buffer', () => {
    const graph = new SplineGraph(buildFigureEightFixture(false));
    const L = graph.mainLength;

    const beforeSeam = graph.sample('main', L - 0.5);
    const atSeam = graph.sample('main', 0);
    const afterSeam = graph.sample('main', 0.5);

    const distBefore = Math.hypot(
      beforeSeam.pos[0] - atSeam.pos[0],
      beforeSeam.pos[1] - atSeam.pos[1],
      beforeSeam.pos[2] - atSeam.pos[2],
    );
    const distAfter = Math.hypot(
      afterSeam.pos[0] - atSeam.pos[0],
      afterSeam.pos[1] - atSeam.pos[1],
      afterSeam.pos[2] - atSeam.pos[2],
    );
    expect(distBefore).toBeLessThan(2);
    expect(distAfter).toBeLessThan(2);

    // Orthonormal right-handed basis: |tan|=|up|=|right|=1, mutually orthogonal, tan x up = right
    const checkOrthonormal = (frame: SplineFrame) => {
      const [tx, ty, tz] = frame.tan;
      const [ux, uy, uz] = frame.up;
      const [rx, ry, rz] = frame.right;
      expect(Math.hypot(tx, ty, tz)).toBeCloseTo(1, 5);
      expect(Math.hypot(ux, uy, uz)).toBeCloseTo(1, 5);
      expect(Math.hypot(rx, ry, rz)).toBeCloseTo(1, 5);
      expect(tx * rx + ty * ry + tz * rz).toBeCloseTo(0, 5);
      expect(tx * ux + ty * uy + tz * uz).toBeCloseTo(0, 5);
      expect(rx * ux + ry * uy + rz * uz).toBeCloseTo(0, 5);
      expect(ty * uz - tz * uy).toBeCloseTo(rx, 5);
      expect(tz * ux - tx * uz).toBeCloseTo(ry, 5);
      expect(tx * uy - ty * ux).toBeCloseTo(rz, 5);
    };

    checkOrthonormal(beforeSeam);
    checkOrthonormal(atSeam);
    checkOrthonormal(afterSeam);

    // Reusing `out` must return the exact same object reference
    const reused = graph.sample('main', 1234, atSeam);
    expect(reused).toBe(atSeam);
    expect(reused.s).toBeCloseTo(1234, 6);
  });

  it('aligns Three.js rotation.y = yaw with local -Z forward and matches zone boundaries exactly', () => {
    const graph = new SplineGraph(buildFigureEightFixture(false));

    // Applying Three.js CCW rotation.y = yaw to (0, 0, -1) yields (-sin(yaw), 0, -cos(yaw))
    for (const s of [0, 350, 900, 1200, 2100, 3600, 4450]) {
      const frame = graph.sample('main', s);
      const horizLen = Math.hypot(frame.tan[0], frame.tan[2]);
      expect(-Math.sin(frame.yaw)).toBeCloseTo(frame.tan[0] / horizLen, 5);
      expect(-Math.cos(frame.yaw)).toBeCloseTo(frame.tan[2] / horizLen, 5);
    }

    // Verify cardinal sign: turning from -Z (yaw=0) toward -X (yaw=+PI/2) is CCW/left (+curve),
    // and facing +X has yaw = -PI/2.
    const quarterTurn = graph.sample('main', 600);
    const quarterNext = graph.sample('main', 605);
    let dYaw = quarterNext.yaw - quarterTurn.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw <= -Math.PI) dYaw += Math.PI * 2;
    expect(Math.sign(quarterTurn.curve)).toBe(Math.sign(dYaw));

    // Verify sample().zone matches getZoneAt() even within sampleStep/2 of a zone boundary (s=300)
    const justBefore = graph.sample('main', 298);
    const justAfter = graph.sample('main', 302);
    expect(justBefore.zone).toBe(graph.getZoneAt(298).slug);
    expect(justBefore.zone).toBe('beach');
    expect(justAfter.zone).toBe(graph.getZoneAt(302).slug);
    expect(justAfter.zone).toBe('flower');
  });
});

describe('SplineGraph Y-branch fork & auto-merge', () => {
  it('detects fork windows and resolves left/right steering cleanly', () => {
    const graph = new SplineGraph(buildFigureEightFixture());

    // Far from any fork
    expect(graph.findForkWindow(200)).toBeNull();

    // Approaching right-side balloon_high branch at forkS = 950
    const windowBefore = graph.findForkWindow(940);
    expect(windowBefore).not.toBeNull();
    expect(windowBefore?.branchId).toBe('balloon_high');
    expect(windowBefore?.side).toBe('right');
    expect(windowBefore?.distanceToFork).toBeCloseTo(10, 6);

    // Centered or steering left does not enter right-side branch
    expect(graph.resolveBranchEntry(950, 0)).toBeNull();
    expect(graph.resolveBranchEntry(950, -2.5)).toBeNull();

    // Steering right enters balloon_high with continuous world position & lateral offset
    const rightEntry = graph.resolveBranchEntry(950, 2.5);
    expect(rightEntry).not.toBeNull();
    expect(rightEntry?.branchId).toBe('balloon_high');
    expect(rightEntry?.s).toBeCloseTo(0, 0);
    expect(rightEntry?.lateralX).toBeCloseTo(2.5, 1);
    if (rightEntry) {
      const mainBefore = graph.sample('main', 950);
      const branchAfter = graph.sample(rightEntry.branchId, rightEntry.s);
      const wx0 = mainBefore.pos[0] + mainBefore.right[0] * 2.5;
      const wy0 = mainBefore.pos[1] + mainBefore.right[1] * 2.5;
      const wz0 = mainBefore.pos[2] + mainBefore.right[2] * 2.5;
      const wx1 = branchAfter.pos[0] + branchAfter.right[0] * rightEntry.lateralX;
      const wy1 = branchAfter.pos[1] + branchAfter.right[1] * rightEntry.lateralX;
      const wz1 = branchAfter.pos[2] + branchAfter.right[2] * rightEntry.lateralX;
      expect(Math.hypot(wx1 - wx0, wy1 - wy0, wz1 - wz0)).toBeLessThan(0.25);
    }

    // Left-side desert_arch branch at forkS = 2150
    expect(graph.resolveBranchEntry(2152, 2.0)).toBeNull();
    const leftEntry = graph.resolveBranchEntry(2152, -2.0);
    expect(leftEntry).not.toBeNull();
    expect(leftEntry?.branchId).toBe('desert_arch');
    expect(leftEntry?.side).toBe('left');
  });

  it('auto-merges branch back onto main at mergeS with continuous lateral offset', () => {
    const graph = new SplineGraph(buildFigureEightFixture());

    const midStep = graph.stepBranch('balloon_high', 50, 25, 1.8);
    expect(midStep.branchId).toBe('balloon_high');
    expect(midStep.s).toBeCloseTo(75, 6);
    expect(midStep.merged).toBe(false);
    expect(midStep.lateralX).toBeCloseTo(1.8, 6);

    // Step past totalLength (200m) by 7.5m -> auto-merge onto main at mergeS (1150) + 7.5
    const mergeStep = graph.stepBranch('balloon_high', 195, 12.5, 1.8);
    expect(mergeStep.merged).toBe(true);
    expect(mergeStep.branchId).toBe('main');
    expect(mergeStep.overflowS).toBeCloseTo(7.5, 6);
    expect(mergeStep.s).toBeCloseTo(1157.5, 6);
    expect(mergeStep.lateralX).toBeCloseTo(1.8, 2);

    // Backing out past s < 0 returns smoothly onto main before forkS
    const backStep = graph.stepBranch('balloon_high', 2, -5, 1.2);
    expect(backStep.merged).toBe(true);
    expect(backStep.branchId).toBe('main');
    expect(backStep.s).toBeCloseTo(947, 6);
    expect(backStep.lateralX).toBeCloseTo(1.2, 2);
  });

  it('recovers smoothly back onto main when rider steers back onto main deck near fork overlap', () => {
    const graph = new SplineGraph(buildFigureEightFixture());

    // Rider entered right-side balloon_high branch, moved 24m in, then steered hard left back onto main deck
    const branchFrame = graph.sample('balloon_high', 24);
    const mainFrame = graph.sample('main', 974);
    const dx = mainFrame.pos[0] - branchFrame.pos[0];
    const dy = mainFrame.pos[1] - branchFrame.pos[1];
    const dz = mainFrame.pos[2] - branchFrame.pos[2];
    const lateralTowardMain =
      dx * branchFrame.right[0] + dy * branchFrame.right[1] + dz * branchFrame.right[2];

    const recovered = graph.resolveBranchExitToMain('balloon_high', 24, lateralTowardMain);
    expect(recovered).not.toBeNull();
    expect(recovered?.branchId).toBe('main');
    expect(Math.abs(recovered?.lateralX ?? 99)).toBeLessThan(1.0);

    // Staying centered on the branch deck does NOT falsely snap back to main
    expect(graph.resolveBranchExitToMain('balloon_high', 36, 0)).toBeNull();
  });
});

describe('SplineGraph overpass vertical disambiguation (projectNear)', () => {
  it('never snaps vertically stacked decks at identical XZ to the wrong deck', () => {
    const graph = new SplineGraph(buildFigureEightFixture());

    const lowerDeck = graph.sample('main', 1200);
    const upperDeck = graph.sample('main', 3600);

    // Verify fixture truly stacks upper and lower decks at identical XZ = (0, 0) with 18m clearance
    expect(lowerDeck.pos[0]).toBeCloseTo(0, 4);
    expect(lowerDeck.pos[2]).toBeCloseTo(0, 4);
    expect(lowerDeck.pos[1]).toBeCloseTo(0, 4);

    expect(upperDeck.pos[0]).toBeCloseTo(0, 4);
    expect(upperDeck.pos[2]).toBeCloseTo(0, 4);
    expect(upperDeck.pos[1]).toBeCloseTo(18, 4);

    // Rider on lower deck near s = 1196
    const projLower = graph.projectNear('main', 1196, 0, 1.5, 0);
    expect(projLower.s).toBeCloseTo(1200, 1);
    expect(projLower.verticalY).toBeCloseTo(1.5, 1);

    // Rider on upper deck near s = 3596
    const projUpper = graph.projectNear('main', 3596, 0, 19.5, 0);
    expect(projUpper.s).toBeCloseTo(3600, 1);
    expect(projUpper.verticalY).toBeCloseTo(1.5, 1);

    // Even a high airborne jump (Y = 12m, closer in Y to upper deck) with lower-deck hintS stays locked to lower deck!
    const projAirborneLower = graph.projectNear('main', 1202, 0, 12, 0, 40);
    expect(Math.abs(projAirborneLower.s - 1200)).toBeLessThan(15);
    expect(projAirborneLower.verticalY).toBeGreaterThan(10);
  });
});

describe('SplineGraph climate blending & wrap-around across zone 15 -> 0', () => {
  it('blends seamlessly across normal boundaries and wraps C1-smoothly across zone 15 -> zone 0', () => {
    const graph = new SplineGraph(buildFigureEightFixture());
    const L = graph.mainLength;

    // Deep interior of zone 0 (beach: [0, 300], blendMeters = 60 -> half = 30)
    const interior = graph.climateBlendAt(150);
    expect(interior).toEqual({ primarySlug: 'beach', secondarySlug: 'beach', weight: 0 });

    // Approaching end of zone 15 (canyon: [4500, 4800]) -> wraps into zone 0 (beach)
    const beforeWrap = graph.climateBlendAt(L - 10);
    expect(beforeWrap.primarySlug).toBe('canyon');
    expect(beforeWrap.secondarySlug).toBe('beach');
    expect(beforeWrap.weight).toBeGreaterThan(0);
    expect(beforeWrap.weight).toBeLessThan(0.5);

    // Exact seam at s = 0 (and s = L)
    const atZero = graph.climateBlendAt(0);
    const atEnd = graph.climateBlendAt(L);
    expect(atZero).toEqual({ primarySlug: 'beach', secondarySlug: 'canyon', weight: 0.5 });
    expect(atEnd).toEqual(atZero);

    // Just past wrap into zone 0 (beach)
    const afterWrap = graph.climateBlendAt(10);
    expect(afterWrap.primarySlug).toBe('beach');
    expect(afterWrap.secondarySlug).toBe('canyon');
    expect(afterWrap.weight).toBeCloseTo(beforeWrap.weight, 6);

    // Verify blended climate values are continuous across the wrap seam (within 1/255 8-bit quantization)
    const bNeg = graph.climateBlendAt(L - 0.01);
    const bPos = graph.climateBlendAt(0.01);
    const cNeg = blendClimate(
      CLIMATE_PROFILES[bNeg.primarySlug],
      CLIMATE_PROFILES[bNeg.secondarySlug],
      bNeg.weight,
    );
    const cPos = blendClimate(
      CLIMATE_PROFILES[bPos.primarySlug],
      CLIMATE_PROFILES[bPos.secondarySlug],
      bPos.weight,
    );
    const maxChannelDiff = (hexA: number, hexB: number): number =>
      Math.max(
        Math.abs(((hexA >>> 16) & 0xff) - ((hexB >>> 16) & 0xff)),
        Math.abs(((hexA >>> 8) & 0xff) - ((hexB >>> 8) & 0xff)),
        Math.abs((hexA & 0xff) - (hexB & 0xff)),
      );
    expect(maxChannelDiff(cNeg.sky[0], cPos.sky[0])).toBeLessThanOrEqual(1);
    expect(maxChannelDiff(cNeg.sky[1], cPos.sky[1])).toBeLessThanOrEqual(1);
    expect(maxChannelDiff(cNeg.sky[2], cPos.sky[2])).toBeLessThanOrEqual(1);
    expect(cNeg.fog[0]).toBeCloseTo(cPos.fog[0], 1);
    expect(cNeg.light.sunPower).toBeCloseTo(cPos.light.sunPower, 3);
  });

  it('interpolates RGB hex colors in linear space (Three.js parity) and cross-fades air particles', () => {
    expect(lerpHexColor(0x00ff00, 0xff0000, 0.5)).toBe(0xbcbc00);
    expect(lerpHexColor(0x102030, 0xf0e0d0, 0)).toBe(0x102030);
    expect(lerpHexColor(0x102030, 0xf0e0d0, 1)).toBe(0xf0e0d0);
    expect(lerpHexColor(0x000000, 0xffffff, 0.5)).toBe(0xbcbcbc);

    // Null air (beach) -> active air (flower)
    const beachToFlower = blendClimate(CLIMATE_PROFILES.beach, CLIMATE_PROFILES.flower, 0.4);
    expect(beachToFlower.air).toEqual(CLIMATE_PROFILES.flower.air);
    expect(beachToFlower.airOpacity).toBeCloseTo(0.4, 6);

    // Active air (aurora) -> active air (dawn) fades to 0 at midpoint to avoid physics pop
    const auroraToDawnMid = blendClimate(CLIMATE_PROFILES.aurora, CLIMATE_PROFILES.dawn, 0.5);
    expect(auroraToDawnMid.airOpacity).toBeCloseTo(0, 6);
    expect(auroraToDawnMid.aurora).toBeCloseTo(0.5, 6);

    // Same climate keeps airOpacity = 1
    const sameAurora = blendClimate(CLIMATE_PROFILES.aurora, CLIMATE_PROFILES.aurora, 0.5);
    expect(sameAurora.airOpacity).toBe(1);
  });
});

describe('16-zone spawn system and audio.json parity', () => {
  it('spawns cleanly for every zone and supports deterministic randomSpawn', () => {
    const graph = new SplineGraph(buildFigureEightFixture());

    for (const slug of PELICAN_ZONE_SLUGS) {
      const spawn = graph.spawnForZone(slug);
      expect(spawn.slug).toBe(slug);
      expect(spawn.branchId).toBe('main');
      expect(graph.zoneAt(spawn.s)).toBe(slug);
    }

    expect(graph.randomSpawn(() => 0).slug).toBe('beach');
    expect(graph.randomSpawn(() => 0.9999).slug).toBe('canyon');

    const firstCurated = graph.curatedRandomSpawn(undefined, () => 0);
    expect(CURATED_ISLAND1_START_ZONES).toContain(firstCurated.slug);
    expect(firstCurated.branchId).toBe('main');
    const secondCurated = graph.curatedRandomSpawn(firstCurated.slug, () => 0);
    expect(CURATED_ISLAND1_START_ZONES).toContain(secondCurated.slug);
    expect(secondCurated.slug).not.toBe(firstCurated.slug);
  });

  it('does not hijack straight main-road riders onto exitOnly bridge spurs without deliberate right steer', () => {
    const fixture = buildFigureEightFixture();
    const mutable = structuredClone(fixture) as unknown as {
      branches: Array<{ id: string; exitOnly?: boolean }>;
    };
    const rightBr = mutable.branches.find((b) => b.id === 'balloon_high');
    if (rightBr) rightBr.exitOnly = true;
    const graph = new SplineGraph(parseRouteSplines(mutable));

    expect(graph.resolveBranchEntry(954, 1.8, { steer: 0 })).toBeNull();
    expect(graph.findAdjacentDeck('main', 954, 1.8, 0)?.switchTarget ?? null).toBeNull();

    const activeChoice =
      graph.findAdjacentDeck('main', 954, 3.1, 0.8)?.switchTarget ??
      graph.resolveBranchEntry(954, 3.1, { steer: 0.8 });
    expect(activeChoice?.branchId).toBe('balloon_high');
  });

  it('matches all 16 zone slugs and maps every Chinese scene name cleanly onto the 6 acoustic BGM sectors in audio.json', () => {
    const audioSongSlugs = Object.keys(audioManifest.songs).sort();
    const schemaSlugs = [...PELICAN_ZONE_SLUGS].sort();
    const climateSlugs = Object.keys(CLIMATE_PROFILES).sort();

    expect(schemaSlugs).toHaveLength(16);
    expect(climateSlugs).toEqual(schemaSlugs);
    expect(audioSongSlugs).toEqual([
      'sector1_coast',
      'sector2_mountain',
      'sector3_snow',
      'sector4_desert',
      'sector5_harbor',
      'sector6_launch',
    ]);

    const songs = audioManifest.songs as Record<string, { loopStart: number; loopEnd: number }>;
    const sceneNameToSlug = audioManifest.scenes as Record<string, string>;
    for (const slug of PELICAN_ZONE_SLUGS) {
      const profile = CLIMATE_PROFILES[slug];
      expect(profile.slug).toBe(slug);
      const mappedSong = sceneNameToSlug[profile.name];
      expect(mappedSong).toBeDefined();
      expect(songs[mappedSong]?.loopEnd).toBeGreaterThan(songs[mappedSong]?.loopStart ?? 0);
      expect(profile.sky).toHaveLength(3);
      expect(profile.fog[1]).toBeGreaterThan(profile.fog[0]);
    }
    expect(songs[sceneNameToSlug.跨海斜拉大桥]?.loopEnd).toBeGreaterThan(0);
    expect(sceneNameToSlug.离岛跨海发射区).toBe('sector6_launch');
  });
});
