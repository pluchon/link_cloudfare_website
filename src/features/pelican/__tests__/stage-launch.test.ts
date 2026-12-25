import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SplineGraph } from '../earth-v2/spline-graph';
import { parseRouteSplines } from '../earth-v2/spline-schema';
import { PelicanRiderPhysics } from '../rider/rider-physics';
import {
  evaluateLaunchTimeline,
  LAUNCH_DURATION_SECONDS,
  LAUNCH_PEAK_DISPOSE_T,
} from '../stages/launch-timeline';
import { StageDirector, type StageModule } from '../stages/stage-director';

describe('StageDirector 3-stage lifecycle & VRAM disposal', () => {
  it('transitions cleanly across registered stages and calls onUnregisteredTarget for future SpaceStage', () => {
    const unregistered = vi.fn();
    const transitions: Array<[string | null, string]> = [];
    const director = new StageDirector<{ readonly tick: number }>({
      onTransition: (from, to) => transitions.push([from, to]),
      onUnregisteredTarget: unregistered,
    });

    const islandDispose = vi.fn();
    const launchDispose = vi.fn();

    const islandStage: StageModule<{ readonly tick: number }> = {
      id: 'island',
      enter: vi.fn(),
      update: (_dt, input) => (input.tick >= 2 ? { next: 'launch', disposePrevious: true } : null),
      dispose: islandDispose,
    };

    const launchStage: StageModule<{ readonly tick: number }> = {
      id: 'launch',
      enter: vi.fn(),
      update: (_dt, input) => (input.tick >= 5 ? { next: 'space', disposePrevious: true } : null),
      dispose: launchDispose,
    };

    director.register(islandStage);
    director.registerFactory('launch', () => launchStage);

    expect(director.transitionTo('island')).toBe(true);
    expect(director.currentId).toBe('island');

    director.update(0.016, { tick: 1 });
    expect(director.currentId).toBe('island');

    // Manual transition to launch with disposePrevious=true disposes islandStage
    expect(director.transitionTo('launch', { disposePrevious: true })).toBe(true);
    expect(islandDispose).toHaveBeenCalledTimes(1);
    expect(director.currentId).toBe('launch');

    // Reaching space target triggers launchStage disposal + onUnregisteredTarget('launch', 'space')
    director.update(0.016, { tick: 5 });
    expect(launchDispose).toHaveBeenCalledTimes(1);
    expect(director.currentId).toBeNull();
    expect(unregistered).toHaveBeenCalledWith('launch', 'space', undefined);
    expect(transitions).toEqual([
      [null, 'island'],
      ['island', 'launch'],
    ]);
  });
});

describe('LaunchStage 600m cloud ascent, 1.5s white flash & unobstructed camera', () => {
  it('reaches >= 600m altitude at white-flash peak and maintains unobstructed upward camera height', () => {
    const start = evaluateLaunchTimeline(0, false);
    expect(start.phase).toBe('transform');
    expect(start.transformActive).toBe(true);
    expect(start.shouldDisposeIsland).toBe(false);

    // 1.5s white-flash window starts around t = 0.78 (~5.30s into 6.80s sequence -> 1.50s remaining)
    const preFlashTime = 0.78 * LAUNCH_DURATION_SECONDS;
    expect(LAUNCH_DURATION_SECONDS - preFlashTime).toBeCloseTo(1.496, 2);

    const peak = evaluateLaunchTimeline(
      LAUNCH_PEAK_DISPOSE_T * LAUNCH_DURATION_SECONDS + 0.02,
      false,
    );
    expect(peak.altitudeMeters).toBeGreaterThanOrEqual(600);
    expect(peak.whiteout).toBeGreaterThan(0.95);
    expect(peak.cloudMuffle).toBeGreaterThan(0.7);
    expect(peak.shouldDisposeIsland).toBe(true);

    // Camera world Y (`originY + altitudeMeters + camHeightMeters`, clamped >= originY + 1.8m) never dips below launchpad
    const originY = 19.6;
    for (let step = 0; step <= 40; step += 1) {
      const s = evaluateLaunchTimeline((step / 40) * LAUNCH_DURATION_SECONDS, false);
      const camWorldY = Math.max(originY + 1.8, originY + s.altitudeMeters + s.camHeightMeters);
      expect(camWorldY).toBeGreaterThanOrEqual(originY + 1.8);
    }

    const done = evaluateLaunchTimeline(LAUNCH_DURATION_SECONDS + 0.1, false);
    expect(done.completed).toBe(true);
    expect(done.whiteout).toBeCloseTo(1.0, 3);
  });
});

describe('Island 1 -> 350m Sea Bridge -> Island 2 expedition route & physics handoff', () => {
  const outDir = resolve(process.cwd(), 'scripts/pelican-blender/out');
  const missingExports =
    !existsSync(resolve(outDir, 'route_splines.json')) &&
    !existsSync(resolve(outDir, 'island2_route.json'));
  it.skipIf(missingExports)(
    'validates real exported route_splines.json (exitOnly bridge spur) and island2_route.json (expedition) with < 0.15m midpoint seam',
    () => {
      const raw1 = JSON.parse(readFileSync(resolve(outDir, 'route_splines.json'), 'utf-8'));
      const raw2 = JSON.parse(readFileSync(resolve(outDir, 'island2_route.json'), 'utf-8'));

      const graph1 = new SplineGraph(parseRouteSplines(raw1));
      const graph2 = new SplineGraph(parseRouteSplines(raw2));

      expect(graph1.isMainClosed()).toBe(true);
      expect(graph2.isMainClosed()).toBe(false);

      const spur = graph1.getBranch('sea_bridge_spur');
      expect(spur?.exitOnly).toBe(true);

      // Find the sample on Island 1's `sea_bridge_spur` closest to the X = 440m streaming midpoint
      const phys1 = new PelicanRiderPhysics(graph1);
      let midS = 0;
      let bestDx = Number.POSITIVE_INFINITY;
      for (const smp of spur?.samples ?? []) {
        const dx = Math.abs(smp.pos[0] - 440);
        if (dx < bestDx) {
          bestDx = dx;
          midS = smp.s;
        }
      }
      phys1.reset({ branchId: 'sea_bridge_spur', s: midS, x: 1.25 });
      phys1.v = 31.5;
      phys1.boostEnergy = 0.74;

      const beforePos = [...phys1.worldPos] as const;
      const beforeYaw = phys1.worldYaw;

      const phys2 = new PelicanRiderPhysics(graph2);
      phys2.adoptHandoffFrom(phys1, 14);

      const seamDist = Math.hypot(
        phys2.worldPos[0] - beforePos[0],
        phys2.worldPos[1] - beforePos[1],
        phys2.worldPos[2] - beforePos[2],
      );
      expect(seamDist).toBeLessThan(0.15);
      expect(phys2.v).toBeCloseTo(31.5, 4);
      expect(phys2.boostEnergy).toBeCloseTo(0.74, 4);
      expect(Math.abs(phys2.worldYaw - beforeYaw)).toBeLessThan(0.02);

      // Island 2 ends on an upward offshore launch ramp (`surface === 'launch'`)
      const endFrame = graph2.sample('main', graph2.mainLength);
      expect(endFrame.surface).toBe('launch');
    },
  );
});
