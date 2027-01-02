import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  asymmetricCruise,
  BASE_MIN_DIST,
  bezier,
  camDistToU,
  computeMiniMapShrink,
  computeScaleRig,
  FREE_DISTANCE,
  formatScaleDistance,
  MAP_MAX_DIST,
  PHYS_MAX_LY,
  PHYS_MIN_LY,
  physLyToU,
  physRsToU,
  returnToBaseWeight,
  SCALE_TICKS,
  smooth,
  smoother,
  U_FREE,
  U_MAP_REF,
  U_STARMAP_UI,
  uToCamDist,
  uToPhysLy,
  uToPhysRs,
} from './constants';

it('releases the visited galaxy smoothly and locks the wall to the base', () => {
  expect(returnToBaseWeight(0)).toBe(0);
  expect(returnToBaseWeight(U_STARMAP_UI)).toBe(0);
  expect(returnToBaseWeight((U_STARMAP_UI + U_MAP_REF) / 2)).toBeCloseTo(0.5);
  expect(returnToBaseWeight(U_MAP_REF)).toBe(1);
  expect(returnToBaseWeight(1)).toBe(1);
});

describe('door constants & continuous 2-stratum log scale math', () => {
  it('inverts physical log scale accurately across [6 Rs, 1.4 Gly]', () => {
    expect(physLyToU(PHYS_MIN_LY)).toBeCloseTo(0, 6);
    expect(physLyToU(PHYS_MAX_LY)).toBeCloseTo(1, 6);
    expect(physRsToU(BASE_MIN_DIST)).toBeCloseTo(0, 6);
    expect(physRsToU(FREE_DISTANCE)).toBeCloseTo(U_FREE, 6);

    for (const u of [0, 0.05, U_FREE, 0.2, 0.35, 0.5, 0.68, 0.85, 1]) {
      expect(physLyToU(uToPhysLy(u))).toBeCloseTo(u, 6);
      expect(physRsToU(uToPhysRs(u))).toBeCloseTo(u, 6);
    }
  });

  it('inverts camera distance bijection strictly and continuously across u in [0, 1]', () => {
    expect(uToCamDist(0)).toBeCloseTo(BASE_MIN_DIST, 6);
    expect(uToCamDist(U_FREE)).toBeCloseTo(FREE_DISTANCE, 6);
    expect(uToCamDist(1)).toBeCloseTo(MAP_MAX_DIST, 6);

    let prevD = -Infinity;
    for (let i = 0; i <= 100; i++) {
      const u = i / 100;
      const d = uToCamDist(u);
      expect(Number.isFinite(d)).toBe(true);
      expect(d).toBeGreaterThan(prevD);
      expect(camDistToU(d)).toBeCloseTo(u, 6);
      prevD = d;
    }
  });

  it('maintains strict continuity and monotonicity across both strata in computeScaleRig', () => {
    const N = 200;
    let prevRig = computeScaleRig(0);
    expect(prevRig.baseScale).toBeCloseTo(1, 6);
    expect(prevRig.holeAlpha).toBeCloseTo(1, 6);
    expect(prevRig.mapOpacity).toBeCloseTo(0, 6);

    for (let i = 1; i <= N; i++) {
      const u = i / N;
      const rig = computeScaleRig(u);

      // All values finite and non-negative
      for (const val of Object.values(rig)) {
        expect(Number.isFinite(val)).toBe(true);
      }
      expect(rig.physLy).toBeGreaterThan(prevRig.physLy);
      expect(rig.physRs).toBeGreaterThan(prevRig.physRs);
      expect(rig.camDist).toBeGreaterThan(prevRig.camDist);

      // Stratum scales shrink monotonically as observer zooms out
      if (u > U_FREE) {
        expect(rig.baseScale).toBeLessThan(prevRig.baseScale);
      } else {
        expect(rig.baseScale).toBeCloseTo(1, 6);
      }
      expect(rig.starmapScale).toBeLessThan(prevRig.starmapScale);

      // Continuity guard: no sudden jumps between adjacent 0.005 steps in opacities or cosmosMix
      expect(Math.abs(rig.holeAlpha - prevRig.holeAlpha)).toBeLessThan(0.08);
      expect(Math.abs(rig.baseCoreOpacity - prevRig.baseCoreOpacity)).toBeLessThan(0.08);
      expect(Math.abs(rig.mapOpacity - prevRig.mapOpacity)).toBeLessThan(0.08);
      expect(Math.abs(rig.cosmosMix - prevRig.cosmosMix)).toBeLessThan(0.05);

      prevRig = rig;
    }

    const refRig = computeScaleRig(U_MAP_REF);
    expect(refRig.starmapScale).toBeCloseTo(1, 6);
    expect(computeScaleRig(0).baseCoreOpacity).toBeCloseTo(0, 6);
    expect(computeScaleRig(0.55).baseCoreOpacity).toBeCloseTo(1, 6);
    expect(prevRig.mapOpacity).toBeCloseTo(1, 6);
    expect(prevRig.baseCoreOpacity).toBeCloseTo(1, 6);
  });

  it('shrinks the mini starmap monotonically toward the top-right corner until starmap handoff', () => {
    expect(computeMiniMapShrink(0)).toEqual({ scale: 1, opacity: 1 });
    expect(computeMiniMapShrink(U_FREE)).toEqual({ scale: 1, opacity: 1 });
    expect(computeMiniMapShrink(U_STARMAP_UI)).toEqual({ scale: 0.2, opacity: 0 });
    expect(computeMiniMapShrink(1)).toEqual({ scale: 0.2, opacity: 0 });

    let prev = computeMiniMapShrink(U_FREE);
    const steps = 60;
    for (let i = 1; i <= steps; i++) {
      const u = U_FREE + ((U_STARMAP_UI - U_FREE) * i) / steps;
      const cur = computeMiniMapShrink(u);
      expect(cur.scale).toBeLessThan(prev.scale);
      expect(cur.opacity).toBeLessThanOrEqual(prev.opacity);
      expect(Math.abs(cur.scale - prev.scale)).toBeLessThan(0.05);
      expect(Math.abs(cur.opacity - prev.opacity)).toBeLessThan(0.12);
      prev = cur;
    }
  });

  it('orders SCALE_TICKS strictly from 6 Rs to 1.4 Gly', () => {
    expect(SCALE_TICKS).toHaveLength(6);
    expect(SCALE_TICKS[0].u).toBe(0);
    expect(SCALE_TICKS[SCALE_TICKS.length - 1].u).toBe(1);
    for (let i = 1; i < SCALE_TICKS.length; i++) {
      expect(SCALE_TICKS[i].u).toBeGreaterThan(SCALE_TICKS[i - 1].u);
    }
    expect(formatScaleDistance(0)).toContain('Rs');
    expect(formatScaleDistance(1)).toContain('Gly');
  });

  it('satisfies boundary conditions for easing curves', () => {
    for (const fn of [smooth, smoother, asymmetricCruise]) {
      expect(fn(0)).toBeCloseTo(0, 6);
      expect(fn(1)).toBeCloseTo(1, 6);
      expect(fn(0.5)).toBeGreaterThan(0);
      expect(fn(0.5)).toBeLessThan(1);
    }
  });

  it('evaluates cubic bezier endpoints and midpoint', () => {
    const p0 = new THREE.Vector3(0, 0, 0);
    const p1 = new THREE.Vector3(0, 4, 0);
    const p2 = new THREE.Vector3(4, 4, 0);
    const p3 = new THREE.Vector3(4, 0, 0);
    const out = new THREE.Vector3();

    bezier(p0, p1, p2, p3, 0, out);
    expect(out.equals(p0)).toBe(true);

    bezier(p0, p1, p2, p3, 1, out);
    expect(out.equals(p3)).toBe(true);

    bezier(p0, p1, p2, p3, 0.5, out);
    expect(out.x).toBeCloseTo(2, 6);
    expect(out.y).toBeCloseTo(3, 6);
  });
});
