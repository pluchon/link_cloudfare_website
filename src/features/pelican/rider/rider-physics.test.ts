import { describe, expect, it } from 'vitest';
import { AutoChaseCamera } from '../camera/chase-camera';
import { PropInstancesValidationError, parsePropInstances } from '../earth-v2/instances';
import { SplineGraph } from '../earth-v2/spline-graph';
import {
  type DayPhase,
  parseRouteSplines,
  type RouteSplinesData,
  type SplineSample,
  type ZoneSlug,
} from '../earth-v2/spline-schema';
import {
  PelicanRiderPhysics,
  RIDER_EFFECT_SECONDS,
  RIDER_SPEED,
  type RiderControls,
  type RiderEvent,
} from './rider-physics';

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
 * Closed figure-8 test island with:
 * - Lower deck crossing (0, 0, 0) at s = 1200 and upper deck crossing (0, 18, 0) at s = 3600
 * - Jump ramp leading onto the upper overpass deck around s = 3560..3600
 * - Right Y-branch `balloon_high` (s = 950..1150) and left Y-branch `desert_arch` (s = 2150..2350)
 */
function buildTestIsland(): RouteSplinesData {
  const zoneLen = 300;
  const totalLength = zoneLen * 16;
  const sampleStep = 10;
  const count = totalLength / sampleStep;
  const radius = 380;

  const evalPos = (s: number): [number, number, number] => {
    const phi = (2 * Math.PI * (s - 1200)) / totalLength;
    return [radius * Math.sin(phi), 9 * (1 - Math.cos(phi)), 0.6 * radius * Math.sin(2 * phi)];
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
  for (let i = 0; i < count; i += 1) {
    const s = i * sampleStep;
    const zoneIndex = Math.min(15, Math.floor(s / zoneLen));
    const meta = ZONE_META[zoneIndex];
    const slug: ZoneSlug = meta ? meta.slug : 'beach';
    const surface =
      slug === 'cave'
        ? 'tunnel'
        : slug === 'cloudbridge'
          ? 'bridge'
          : s >= 4210 && s <= 4230
            ? 'launch'
            : 'ground';
    samples.push({
      s,
      pos: evalPos(s),
      tan: evalTan(s),
      up: [0, 1, 0],
      width: slug === 'beach' ? 11 : 8,
      zone: slug,
      surface,
    });
  }

  const makeBranch = (
    id: string,
    forkS: number,
    mergeS: number,
    side: 'left' | 'right',
    zone: ZoneSlug,
  ) => {
    const branchSpan = mergeS - forkS;
    const steps = 20;
    const sign = side === 'right' ? 1 : -1;
    const positions: Array<[number, number, number]> = [];
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const mainS = forkS + u * branchSpan;
      const base = evalPos(mainS);
      const tan = evalTan(mainS);
      const rx = -tan[2];
      const rz = tan[0];
      const rLen = Math.hypot(rx, rz) || 1;
      const bell = Math.sin(Math.PI * u) ** 2;
      const offset = sign * 16 * bell;
      positions.push([
        base[0] + (rx / rLen) * offset,
        base[1] + 2 * bell,
        base[2] + (rz / rLen) * offset,
      ]);
    }
    const branchSamples: SplineSample[] = positions.map((pos, i) => {
      const prev = positions[Math.max(0, i - 1)] ?? pos;
      const next = positions[Math.min(steps, i + 1)] ?? pos;
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const dz = next[2] - prev[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      return {
        s: (i / steps) * branchSpan,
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
    roadWidth: meta.slug === 'beach' ? 11 : 8,
    dayPhase: meta.dayPhase,
    asymmetricProfile: 'balanced',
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
        id: 'upper_deck_ramp',
        branchId: 'main',
        s: 3565,
        kind: 'ramp',
        pos: evalPos(3565),
        radius: 7.5,
        lift: 11,
      },
      {
        id: 'upper_deck_rings',
        branchId: 'main',
        s: 3585,
        kind: 'ring_arc',
        pos: evalPos(3585),
        radius: 6.5,
        lift: 4,
      },
    ],
    waterways: [
      {
        id: 'river_main',
        kind: 'river',
        points: [
          [0, 18, 0, 20],
          [120, 0, 40, 28],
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

function stepSeconds(
  physics: PelicanRiderPhysics,
  seconds: number,
  controls: RiderControls,
  dt = 1 / 60,
): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i += 1) {
    physics.step(dt, controls);
  }
}

describe('PelicanRiderPhysics closed-loop riding, boost & power-ups', () => {
  it('reaches cruise/boost speeds, wraps seamlessly across zone 15 -> 0, and recovers from gentle bump', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    rider.reset({ branchId: 'main', s: graph.mainLength - 40 });
    stepSeconds(rider, 3.0, { steer: 0, dash: false });

    expect(rider.s).toBeLessThan(200);
    expect(rider.frame.zone).toBe('beach');
    expect(rider.v).toBeGreaterThan(RIDER_SPEED.cruise - 3);

    const energyBefore = rider.boostEnergy;
    stepSeconds(rider, 1.5, { steer: 0, dash: true });
    expect(events).toContain('dash');
    expect(rider.v).toBeGreaterThan(RIDER_SPEED.cruise + 3);
    expect(rider.boostEnergy).toBeLessThan(energyBefore);

    const energyAfterDrain = rider.boostEnergy;
    stepSeconds(rider, 1.5, { steer: 0, dash: false });
    expect(rider.boostEnergy).toBeGreaterThan(energyAfterDrain);

    const speedBeforeBump = rider.v;
    rider.bump(1);
    expect(rider.v).toBeLessThan(speedBeforeBump);
    expect(rider.v).toBeGreaterThanOrEqual(10);
    expect(rider.squash).toBeGreaterThan(0.4);
  });

  it('supports sprint (dash), Space turbo, chili fever, rocket blast, magnet, bolt, pad, and spring', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    // 1. Dash (↑) vs Space Turbo speed & drain rate
    rider.reset({ branchId: 'main', s: 100 });
    stepSeconds(rider, 2.0, { steer: 0, dash: true, turbo: false });
    const dashSpeed = rider.v;
    const dashDrain = 1 - rider.boostEnergy;
    expect(events).toContain('dash');
    expect(dashSpeed).toBeGreaterThan(RIDER_SPEED.cruise + 4);

    // Bolt canister refills boost completely to 1.0
    rider.refillBoost(1);
    expect(rider.boostEnergy).toBe(1);

    // Hold Space turbo accelerates faster and drains boost at 2x dash rate
    stepSeconds(rider, 2.0, { steer: 0, dash: false, turbo: true });
    const turboDrain = 1 - rider.boostEnergy;
    expect(events).toContain('turbo');
    expect(rider.v).toBeGreaterThan(dashSpeed + 3);
    expect(turboDrain).toBeGreaterThan(dashDrain * 1.6);

    // 2. Chili fever keeps boost at 1.0 even while holding Space turbo
    rider.igniteFever();
    expect(rider.fever).toBeCloseTo(RIDER_EFFECT_SECONDS.fever, 4);
    stepSeconds(rider, 1.5, { steer: 0, turbo: true });
    expect(rider.boostEnergy).toBe(1);
    expect(rider.fever).toBeLessThan(RIDER_EFFECT_SECONDS.fever);
    expect(rider.v).toBeGreaterThan(RIDER_SPEED.turbo);

    // 3. Rocket super blast surges to top blast speed and shrugs off obstacle bump speed loss
    rider.launchRocket();
    expect(events).toContain('blast');
    stepSeconds(rider, 0.8, { steer: 0 });
    expect(rider.v).toBeGreaterThan(RIDER_SPEED.blast - 2);
    const blastSpeed = rider.v;
    rider.bump(-1);
    expect(rider.v).toBe(blastSpeed);

    // 4. Magnet timer & boost pad surge
    rider.activateMagnet();
    expect(rider.magnet).toBeCloseTo(RIDER_EFFECT_SECONDS.magnet, 4);
    rider.triggerPad();
    expect(events).toContain('pad');
    expect(rider.surge).toBeCloseTo(RIDER_EFFECT_SECONDS.surge, 4);
    stepSeconds(rider, 0.5, { steer: 0 });
    expect(rider.magnet).toBeLessThan(RIDER_EFFECT_SECONDS.magnet);
    expect(rider.surge).toBeLessThan(RIDER_EFFECT_SECONDS.surge);

    // 5. Bouncy spring launches briskly and lands cleanly under snappy GRAVITY = 19 m/s^2
    rider.reset({ branchId: 'main', s: 200 });
    rider.triggerSpring(13.5);
    expect(events).toContain('spring');
    expect(rider.grounded).toBe(false);
    expect(rider.vy).toBeGreaterThanOrEqual(13.5);
    stepSeconds(rider, 2.2, { steer: 0 });
    expect(rider.grounded).toBe(true);
    expect(events).toContain('land');
  });
});

describe('PelicanRiderPhysics Y-branch selection & auto-merge', () => {
  it('enters right Y-branch on right steer and auto-merges smoothly back onto main', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    rider.reset({ branchId: 'main', s: 925, x: 1.5 });
    stepSeconds(rider, 2.0, { steer: 0.65 });

    expect(events).toContain('branch');
    expect(rider.branchId).toBe('balloon_high');

    stepSeconds(rider, 14.5, { steer: 0 });
    expect(events).toContain('merge');
    expect(rider.branchId).toBe('main');
    expect(rider.s).toBeGreaterThan(1150);
  });

  it('stays on main when centered past a Y-branch and enters left branch on left steer', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    rider.reset({ branchId: 'main', s: 930, x: 0 });
    stepSeconds(rider, 2.0, { steer: 0 });
    expect(rider.branchId).toBe('main');
    expect(events).not.toContain('branch');

    rider.reset({ branchId: 'main', s: 2128, x: -1.5 });
    stepSeconds(rider, 2.0, { steer: -0.65 });
    expect(rider.branchId).toBe('desert_arch');
    expect(events).toContain('branch');
  });

  it('allows late-fork regret switching in both directions while decks remain physically reachable', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    // 1. Late main -> branch switch (45m past forkS=950, beyond the old 34m cutoff)
    rider.reset({ branchId: 'main', s: 995, x: 2.0 });
    stepSeconds(rider, 1.2, { steer: 1 });
    expect(rider.branchId).toBe('balloon_high');
    expect(events).toContain('branch');

    // 2. Late regret branch -> main switch: steer hard left back onto main while decks still touch
    events.length = 0;
    rider.reset({ branchId: 'balloon_high', s: 45, x: 0 });
    stepSeconds(rider, 1.4, { steer: -1 });
    expect(rider.branchId).toBe('main');
    expect(events).toContain('merge');

    // 3. Road clearance helpers reject poles inside branch corridors
    expect(graph.isInsideAnyBranchSpan(1050, 40)).toBe(true);
    expect(graph.isInsideAnyBranchSpan(400, 40)).toBe(false);
    const brFrame = graph.sample('balloon_high', 100);
    expect(
      graph.isPointNearAnyRoad(brFrame.pos[0], brFrame.pos[1], brFrame.pos[2], 1.8, 1050),
    ).toBe(true);
  });
});

describe('PelicanRiderPhysics arcade jump arc & overpass-safe landing', () => {
  it('launches crisply off ramp under arcade gravity and lands on the upper overpass deck', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    // Approach ramp at s=3565 -> arcs over upper overpass deck at s=3600 (y=18m over lower y=0m)
    rider.reset({ branchId: 'main', s: 3545, x: 0 });
    rider.v = RIDER_SPEED.cruise;

    let airborneFrames = 0;
    let peakHeight = 0;

    for (let i = 0; i < 240; i += 1) {
      rider.step(1 / 60, { steer: 0 });
      if (!rider.grounded) airborneFrames += 1;
      if (rider.y > peakHeight) peakHeight = rider.y;
      if (airborneFrames > 10 && rider.grounded) break;
    }

    expect(events).toContain('takeoff');
    expect(events).toContain('land');
    // Snappy arcade arc (~1.0-1.6s hangtime, NOT endless slow glide!)
    expect(airborneFrames).toBeGreaterThan(30);
    expect(airborneFrames).toBeLessThan(120);
    expect(peakHeight).toBeGreaterThan(20);

    // Must land cleanly on the UPPER deck (y ~ 17-18m), NEVER snap to lower deck (y ~ 0m)
    expect(rider.grounded).toBe(true);
    expect(rider.y).toBeGreaterThan(15);
    expect(rider.s).toBeGreaterThan(3580);

    // Continue riding across the stacked overpass crossing (s=3600) and stay on the upper deck
    stepSeconds(rider, 1.5, { steer: 0 });
    expect(rider.s).toBeGreaterThan(3605);
    expect(rider.y).toBeGreaterThan(15);
  });
});

describe('PelicanRiderPhysics 3-zone smooth shoulder cushion', () => {
  it('cushions sustained full-steer inside shoulder envelope and gently guides back when released', () => {
    const graph = new SplineGraph(buildTestIsland());
    const rider = new PelicanRiderPhysics(graph);
    rider.reset({ branchId: 'main', s: 1000, x: 0 });

    // Sustained right steer settles cleanly at outer shoulder cushion (halfWidth + 2.4m)
    stepSeconds(rider, 4.0, { steer: 1 });
    const halfWidth = rider.frame.width * 0.5;
    expect(rider.x).toBeGreaterThan(halfWidth);
    expect(rider.x).toBeLessThanOrEqual(halfWidth + 4.81);

    // Releasing steer lets progressive Zone 2 inward torque smoothly guide rider back toward road
    const xAtShoulder = rider.x;
    stepSeconds(rider, 2.0, { steer: 0 });
    expect(rider.x).toBeLessThan(xAtShoulder - 0.8);
  });
});

describe('AutoChaseCamera ready orbit, road-anchored follow & cave anti-clipping', () => {
  it('frames rider from front-3/4 orbit on ready, tightens inside cave tunnels, and respects raycast probes', () => {
    const graph = new SplineGraph(buildTestIsland());
    const camera = new AutoChaseCamera();

    // 1. Front-hero ready orbit stays ahead of the rider (+tan) across all times (gentle ±18° sway)
    const startFrame = graph.sample('main', 400);
    for (const sampleTime of [0, 5, 12, 25]) {
      const orbit = camera.updateReadyOrbit(0, startFrame.pos, startFrame, sampleTime, false, true);
      const toCamX = orbit.pos[0] - startFrame.pos[0];
      const toCamZ = orbit.pos[2] - startFrame.pos[2];
      const aheadDot = toCamX * startFrame.tan[0] + toCamZ * startFrame.tan[2];
      const sideDot = toCamX * startFrame.right[0] + toCamZ * startFrame.right[2];
      expect(aheadDot).toBeGreaterThan(4.5);
      expect(Math.abs(sideDot)).toBeLessThan(2.0);
    }

    // 2. Open ground chase + rocket blast FOV punch
    const groundState = camera.snap({
      riderPos: startFrame.pos,
      frame: startFrame,
      lateralX: 0,
      speed: 20,
      lean: 0,
      boosting: false,
      blasting: false,
      surface: 'ground',
    });

    for (let i = 0; i < 90; i += 1) {
      camera.update(1 / 60, {
        riderPos: startFrame.pos,
        frame: startFrame,
        lateralX: 0,
        speed: 46,
        lean: 0,
        boosting: true,
        blasting: true,
        surface: 'ground',
      });
    }
    expect(camera.state().fov).toBeGreaterThan(groundState.fov + 12);

    // 3. Entering Crystal Cave (`surface === 'tunnel'`) tightens distance & lowers height smoothly
    const caveFrame = graph.sample('main', 3400);
    for (let i = 0; i < 120; i += 1) {
      camera.update(1 / 60, {
        riderPos: caveFrame.pos,
        frame: caveFrame,
        lateralX: 0,
        speed: 20,
        lean: 0,
        boosting: false,
        surface: 'tunnel',
      });
    }
    const caveState = camera.state();
    expect(caveState.tunnelFactor).toBeGreaterThan(0.9);
    expect(caveState.distance).toBeLessThan(5.4);
    expect(caveState.height).toBeLessThan(2.4);

    // 4. Ceiling/wall raycast obstruction probe pulls camera in immediately, then eases back out
    const blocked = camera.update(
      1 / 60,
      {
        riderPos: caveFrame.pos,
        frame: caveFrame,
        lateralX: 0,
        speed: 20,
        lean: 0,
        boosting: false,
        surface: 'tunnel',
      },
      () => 0.55,
    );
    expect(blocked.clearanceFraction).toBeLessThan(0.5);

    for (let i = 0; i < 90; i += 1) {
      camera.update(
        1 / 60,
        {
          riderPos: caveFrame.pos,
          frame: caveFrame,
          lateralX: 0,
          speed: 20,
          lean: 0,
          boosting: false,
          surface: 'tunnel',
        },
        () => null,
      );
    }
    expect(camera.state().clearanceFraction).toBeGreaterThan(0.95);
  });
});

describe('parsePropInstances contract validator', () => {
  it('validates well-formed instances.json and rejects invalid zone/scale entries', () => {
    const parsed = parsePropInstances({
      version: 1,
      props: {
        pine: [{ pos: [10, 2, -30], rotY: 1.2, scale: 1.1, zone: 'pine' }],
      },
    });
    expect(parsed.props.pine).toHaveLength(1);

    expect(() =>
      parsePropInstances({
        version: 1,
        props: { pine: [{ pos: [0, 0, 0], rotY: 0, scale: -1, zone: 'pine' }] },
      }),
    ).toThrow(PropInstancesValidationError);

    expect(() =>
      parsePropInstances({
        version: 1,
        props: { pine: [{ pos: [0, 0, 0], rotY: 0, scale: 1, zone: 'mars' }] },
      }),
    ).toThrow(PropInstancesValidationError);
  });
});

describe('PelicanRiderPhysics finish-line coastToStop', () => {
  it('rolls forward a bounded celebratory distance and comes to a complete halt (v === 0)', () => {
    const graph = new SplineGraph(buildTestIsland());
    const rider = new PelicanRiderPhysics(graph);
    rider.reset({ branchId: 'main', s: 100 });
    stepSeconds(rider, 2.0, { steer: 0, dash: true });
    expect(rider.v).toBeGreaterThan(22);

    const startDist = rider.distanceTraveled;
    for (let i = 0; i < 180; i++) {
      rider.coastToStop(1 / 60);
    }
    const rolled = rider.distanceTraveled - startDist;
    expect(rider.v).toBe(0);
    expect(rolled).toBeGreaterThan(10);
    expect(rolled).toBeLessThan(45);

    // Extra ticks keep the rider parked stationary
    const haltedDist = rider.distanceTraveled;
    for (let i = 0; i < 60; i++) {
      rider.coastToStop(1 / 60);
    }
    expect(rider.v).toBe(0);
    expect(rider.distanceTraveled).toBe(haltedDist);
  });
});

describe('PelicanRiderPhysics overdrive, phantom-jump guard & branch steering intent', () => {
  it('activates Tier-2 overdrive on sustained Space hold strictly below rocket speed and resets on release', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    rider.reset({ branchId: 'main', s: 100 });
    // Before 1.35s hold, turbo is active but overdrive is not yet triggered
    stepSeconds(rider, 0.9, { steer: 0, turbo: true });
    expect(rider.turbo).toBe(true);
    expect(rider.overdrive).toBe(false);

    // Sustaining past 1.35s triggers overdrive (> turbo, strictly < rocket)
    stepSeconds(rider, 1.4, { steer: 0, turbo: true });
    expect(events).toContain('overdrive');
    expect(rider.overdrive).toBe(true);
    expect(rider.v).toBeGreaterThan(RIDER_SPEED.turbo + 1.5);
    expect(rider.v).toBeLessThan(RIDER_SPEED.blast);

    // Releasing Space clears overdrive cleanly
    stepSeconds(rider, 0.2, { steer: 0, turbo: false });
    expect(rider.overdrive).toBe(false);
  });

  it('never phantom-jumps on bare surface === "launch" without a visible ramp or spring', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    // In buildTestIsland(), s in [4210..4230] has surface === 'launch' but NO glideFeature ramp
    rider.reset({ branchId: 'main', s: 4195, x: 0 });
    rider.v = RIDER_SPEED.cruise;
    stepSeconds(rider, 2.2, { steer: 0 });
    expect(rider.s).toBeGreaterThan(4230);
    expect(rider.grounded).toBe(true);
    expect(events).not.toContain('takeoff');
  });

  it('respects opposite steering intent at a fork mouth and avoids hijacking into a branch', () => {
    const graph = new SplineGraph(buildTestIsland());
    const rider = new PelicanRiderPhysics(graph);

    // Rider is slightly right of center (+1.9m) right at the right-hand fork mouth (s=950),
    // but is actively steering LEFT (-0.8) to stay on main -> must NOT enter balloon_high.
    const rejected = graph.resolveBranchEntry(951, 1.9, { steer: -0.8 });
    expect(rejected).toBeNull();

    // Same position while steering RIGHT (+0.6) enters cleanly
    const accepted = graph.resolveBranchEntry(951, 1.9, { steer: 0.6 });
    expect(accepted?.branchId).toBe('balloon_high');
    expect(rider.branchId).toBe('main');
  });
});

describe('Nested sub-fork topology & fork-merge camera continuity', () => {
  function buildNestedForkIsland(): RouteSplinesData {
    const base = buildTestIsland();
    const parentBr = base.branches.find((b) => b.id === 'balloon_high');
    if (!parentBr) throw new Error('missing balloon_high');

    // Build nested sub-fork off balloon_high (s = 40..160)
    const forkS = 40;
    const mergeS = 160;
    const span = mergeS - forkS;
    const steps = 12;
    const sampleParent = (s: number) => {
      const u = Math.max(0, Math.min(1, s / parentBr.totalLength));
      const idx = Math.min(
        parentBr.samples.length - 2,
        Math.floor(u * (parentBr.samples.length - 1)),
      );
      const a = parentBr.samples[idx];
      const b = parentBr.samples[idx + 1];
      const seg = Math.max(1e-5, b.s - a.s);
      const t = Math.max(0, Math.min(1, (s - a.s) / seg));
      const pos: [number, number, number] = [
        a.pos[0] + (b.pos[0] - a.pos[0]) * t,
        a.pos[1] + (b.pos[1] - a.pos[1]) * t,
        a.pos[2] + (b.pos[2] - a.pos[2]) * t,
      ];
      const tx = a.tan[0] + (b.tan[0] - a.tan[0]) * t;
      const ty = a.tan[1] + (b.tan[1] - a.tan[1]) * t;
      const tz = a.tan[2] + (b.tan[2] - a.tan[2]) * t;
      const tl = Math.hypot(tx, ty, tz) || 1;
      return { pos, tan: [tx / tl, ty / tl, tz / tl] as [number, number, number] };
    };

    const positions: Array<[number, number, number]> = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const p = sampleParent(forkS + u * span);
      const rx = -p.tan[2];
      const rz = p.tan[0];
      const rl = Math.hypot(rx, rz) || 1;
      const bell = Math.sin(Math.PI * u) ** 2;
      positions.push([
        p.pos[0] + (rx / rl) * 14 * bell,
        p.pos[1] + 1.5 * bell,
        p.pos[2] + (rz / rl) * 14 * bell,
      ]);
    }
    const subSamples: SplineSample[] = positions.map((pos, i) => {
      const prev = positions[Math.max(0, i - 1)] ?? pos;
      const next = positions[Math.min(steps, i + 1)] ?? pos;
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const dz = next[2] - prev[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      return {
        s: (i / steps) * span,
        pos,
        tan: [dx / len, dy / len, dz / len],
        up: [0, 1, 0],
        width: 7.0,
        zone: 'balloon',
        surface: 'ground',
      };
    });

    return parseRouteSplines({
      ...base,
      branches: [
        ...base.branches,
        {
          id: 'balloon_sub_spur',
          parent: 'balloon_high',
          forkS,
          mergeS,
          side: 'right',
          totalLength: span,
          samples: subSamples,
        },
      ],
    });
  }

  it('traverses a nested sub-fork (main -> balloon_high -> balloon_sub_spur -> balloon_high -> main)', () => {
    const graph = new SplineGraph(buildNestedForkIsland());
    const rider = new PelicanRiderPhysics(graph);

    // Start inside balloon_high approaching sub-fork at s=40
    rider.reset({ branchId: 'balloon_high', s: 25, x: 2.2 });
    rider.v = RIDER_SPEED.cruise;

    let enteredSubSpur = false;
    let returnedToParent = false;
    let returnedToMain = false;

    for (let i = 0; i < 850; i++) {
      const steer = rider.branchId === 'balloon_high' && !enteredSubSpur ? 0.65 : 0;
      rider.step(1 / 60, { steer });
      if (rider.branchId === 'balloon_sub_spur') enteredSubSpur = true;
      if (enteredSubSpur && rider.branchId === 'balloon_high') returnedToParent = true;
      if (returnedToParent && rider.branchId === 'main') {
        returnedToMain = true;
        break;
      }
    }

    expect(enteredSubSpur).toBe(true);
    expect(returnedToParent).toBe(true);
    expect(returnedToMain).toBe(true);
  });

  it('preserves smooth chase-camera position across branch merge without lateral snap', () => {
    const graph = new SplineGraph(buildTestIsland());
    const rider = new PelicanRiderPhysics(graph);
    const cam = new AutoChaseCamera();

    // Start near the end of balloon_high and ride across the merge back onto main
    rider.reset({ branchId: 'balloon_high', s: 175, x: 1.8 });
    rider.v = RIDER_SPEED.cruise;
    const toCamInput = () => {
      const frame = graph.sample(rider.branchId, rider.s);
      return {
        riderPos: rider.worldPos,
        frame,
        lateralX: rider.x,
        speed: rider.v,
        lean: rider.lean,
        boosting: false,
        surface: frame.surface,
        branchId: rider.branchId,
      };
    };
    const init = cam.snap(toCamInput());

    let maxFrameCamJump = 0;
    let prevX = init.pos[0];
    let prevZ = init.pos[2];
    let merged = false;

    for (let i = 0; i < 180; i++) {
      rider.step(1 / 60, { steer: 0 });
      const st = cam.update(1 / 60, toCamInput());
      const jump = Math.hypot(st.pos[0] - prevX, st.pos[2] - prevZ);
      if (jump > maxFrameCamJump) maxFrameCamJump = jump;
      prevX = st.pos[0];
      prevZ = st.pos[2];
      if (rider.branchId === 'main') merged = true;
    }

    expect(merged).toBe(true);
    // At ~20 m/s over 1/60s, forward travel is ~0.33m/frame; any snap would jump > 1.5m
    expect(maxFrameCamJump).toBeLessThan(1.1);
  });

  it('transitions frame.zone smoothly along a cross-zone canyon fork before merging onto main', () => {
    const base = buildTestIsland();
    const g0 = new SplineGraph(base);
    // Cross-zone branch: starts in flower (zone 1, s=360), ends in sakura (zone 2, s=740)
    const forkS = 360;
    const mergeS = 740;
    const span = mergeS - forkS;
    const steps = 40;
    const crossSamples: SplineSample[] = Array.from({ length: steps + 1 }, (_, i) => {
      const u = i / steps;
      const f = g0.sample('main', forkS + u * span);
      const offset = -36 * Math.sin(Math.PI * u);
      const pos: [number, number, number] = [
        f.pos[0] + f.right[0] * offset,
        f.pos[1] + 4 * Math.sin(Math.PI * u),
        f.pos[2] + f.right[2] * offset,
      ];
      return {
        s: u * span,
        pos,
        tan: [...f.tan] as [number, number, number],
        up: [0, 1, 0],
        width: 6.4,
        zone: u < 0.5 ? 'flower' : 'sakura',
        surface: 'ground',
      };
    });
    const crossIsland = parseRouteSplines({
      ...base,
      branches: [
        ...base.branches,
        {
          id: 'flower_sakura_cliffway',
          parent: 'main',
          forkS,
          mergeS,
          side: 'left',
          totalLength: span,
          samples: crossSamples,
        },
      ],
    });
    const graph = new SplineGraph(crossIsland);
    const rider = new PelicanRiderPhysics(graph);

    rider.reset({ branchId: 'main', s: forkS - 14, x: -2.2 });
    rider.v = RIDER_SPEED.cruise;

    const seenZonesOnBranch = new Set<string>();
    let enteredCrossBranch = false;
    let mergedBack = false;
    for (let i = 0; i < 1500; i += 1) {
      const steer = rider.branchId === 'main' && !enteredCrossBranch ? -0.65 : 0;
      rider.step(1 / 60, { steer });
      if (rider.branchId === 'flower_sakura_cliffway') {
        enteredCrossBranch = true;
        seenZonesOnBranch.add(rider.frame.zone);
      } else if (enteredCrossBranch && rider.branchId === 'main') {
        mergedBack = true;
        break;
      }
    }

    expect(enteredCrossBranch).toBe(true);
    expect(seenZonesOnBranch.has('flower')).toBe(true);
    expect(seenZonesOnBranch.has('sakura')).toBe(true);
    expect(mergedBack).toBe(true);
    expect(rider.frame.zone).toBe('sakura');
  });
});

describe('PelicanRiderPhysics strict non-stacking speed hierarchy', () => {
  it('enforces rocket > pad > overdrive > turbo > fever > dash > cruise without stacking and recovers cleanly', () => {
    expect(RIDER_SPEED.blast).toBeGreaterThan(RIDER_SPEED.surge);
    expect(RIDER_SPEED.surge).toBeGreaterThan(RIDER_SPEED.overdrive);
    expect(RIDER_SPEED.overdrive).toBeGreaterThan(RIDER_SPEED.turbo);
    expect(RIDER_SPEED.turbo).toBeGreaterThan(RIDER_SPEED.fever);
    expect(RIDER_SPEED.fever).toBeGreaterThan(RIDER_SPEED.dash);
    expect(RIDER_SPEED.dash).toBeGreaterThan(RIDER_SPEED.cruise);

    const graph = new SplineGraph(buildTestIsland());
    const rider = new PelicanRiderPhysics(graph);

    // Chili fever + overdrive never stacks above overdrive speed
    rider.reset({ branchId: 'main', s: 200 });
    rider.igniteFever();
    stepSeconds(rider, 2.5, { steer: 0, turbo: true });
    expect(rider.overdrive).toBe(true);
    expect(rider.v).toBeLessThanOrEqual(RIDER_SPEED.overdrive + 0.05);

    // Rocket + boost pad + fever + overdrive never stacks above rocket speed
    rider.triggerPad();
    rider.launchRocket();
    stepSeconds(rider, 1.5, { steer: 0, turbo: true });
    expect(rider.v).toBeLessThanOrEqual(RIDER_SPEED.blast + 0.05);
    expect(rider.v).toBeGreaterThan(RIDER_SPEED.surge + 1.0);

    // After rocket expires while still holding turbo, settles smoothly to overdrive tier (never snaps to 0)
    stepSeconds(rider, RIDER_EFFECT_SECONDS.blast + 1.2, { steer: 0, turbo: true });
    expect(rider.blast).toBe(0);
    expect(rider.v).toBeLessThanOrEqual(RIDER_SPEED.overdrive + 0.5);
    expect(rider.v).toBeGreaterThan(RIDER_SPEED.turbo);

    // Releasing turbo smoothly coasts back down toward cruise speed
    stepSeconds(rider, 6.0, { steer: 0, turbo: false });
    expect(rider.v).toBeLessThan(RIDER_SPEED.dash);
  });
});

describe('PelicanRiderPhysics Milestone A v2.1 upgrades (3s rocket, suspension, guardrail bounce, 1.2s water rescue)', () => {
  it('uses a 3.0s rocket countdown, compresses landing suspension smoothly, and bounces elastically off bridge guardrails', () => {
    expect(RIDER_EFFECT_SECONDS.blast).toBe(3.0);

    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    // 1. Landing suspension shock-absorption compresses downward (< -0.02m) on jump landing and rebounds cleanly
    rider.reset({ branchId: 'main', s: 200, x: 0 });
    rider.triggerSpring(13.5);
    let minSuspension = 0;
    for (let i = 0; i < 180; i += 1) {
      rider.step(1 / 60, { steer: 0 });
      if (rider.suspensionOffset < minSuspension) {
        minSuspension = rider.suspensionOffset;
      }
    }
    expect(events).toContain('land');
    expect(minSuspension).toBeLessThan(-0.02);
    expect(Math.abs(rider.suspensionOffset)).toBeLessThan(0.015);

    // 2. Elastic guardrail bounce-back + tangential forward glide on bridge surface (cloudbridge: s=4250..4480)
    events.length = 0;
    rider.reset({ branchId: 'main', s: 4260, x: 0 });
    rider.v = 26;
    const speedBeforeScrape = rider.v;
    let bounced = false;
    for (let i = 0; i < 120; i += 1) {
      rider.step(1 / 60, { steer: 1 });
      if (events.includes('rail_bounce')) {
        bounced = true;
        break;
      }
    }
    expect(bounced).toBe(true);
    // Retains tangential speed (never sticks or freezes) and reflects inward from outer rail
    expect(rider.v).toBeGreaterThan(speedBeforeScrape * 0.82);
    expect(rider.heading).toBeLessThan(0);
  });

  it('triggers cute 1.2s water-fall rescue when riding off a coastal cliff into the sea and resets to safe centerline', () => {
    const graph = new SplineGraph(buildTestIsland());
    const events: RiderEvent[] = [];
    const rider = new PelicanRiderPhysics(graph, (ev) => events.push(ev));

    // Spawn on coastal beach road (s=80, zone='beach', y ~ 8.0m) and steer toward the oceanward cliff edge
    rider.reset({ branchId: 'main', s: 80, x: 0 });
    const f = rider.frame;
    const outwardDot = f.pos[0] * f.right[0] + f.pos[2] * f.right[2];
    const oceanSteer = outwardDot >= 0 ? 1 : -1;

    let enteredWaterRescue = false;
    for (let i = 0; i < 240; i += 1) {
      rider.step(1 / 60, { steer: oceanSteer, dash: true });
      if (rider.rescue > 0 && rider.waterRescue) {
        enteredWaterRescue = true;
        expect(rider.rescue).toBeCloseTo(1.2, 1);
        break;
      }
    }
    expect(enteredWaterRescue).toBe(true);
    expect(events).toContain('rescue');

    // Step 1.25s to complete the 1.2s water rescue back onto the safe road centerline (x === 0)
    stepSeconds(rider, 1.25, { steer: 0 });
    expect(rider.rescue).toBe(0);
    expect(rider.waterRescue).toBe(false);
    expect(rider.grounded).toBe(true);
    expect(Math.abs(rider.x)).toBeLessThan(0.05);
  });
});
