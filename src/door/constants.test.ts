import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  asymmetricCruise,
  BASE_MAX_DIST,
  BASE_MIN_DIST,
  baseDistToU,
  bezier,
  MAP_MAX_DIST,
  MAP_MIN_DIST,
  mapDistToU,
  SCALE_SPLIT,
  smooth,
  smoother,
  uToBaseDist,
  uToMapDist,
} from './constants';

describe('door constants & scale math', () => {
  it('inverts base log scale accurately within [BASE_MIN_DIST, BASE_MAX_DIST]', () => {
    expect(baseDistToU(BASE_MIN_DIST)).toBeCloseTo(0, 6);
    expect(baseDistToU(BASE_MAX_DIST)).toBeCloseTo(SCALE_SPLIT, 6);
    for (const d of [6, 18, 45, 120, 240]) {
      expect(uToBaseDist(baseDistToU(d))).toBeCloseTo(d, 5);
    }
  });

  it('inverts starmap log scale accurately within [MAP_MIN_DIST, MAP_MAX_DIST]', () => {
    expect(mapDistToU(MAP_MIN_DIST)).toBeCloseTo(SCALE_SPLIT, 6);
    expect(mapDistToU(MAP_MAX_DIST)).toBeCloseTo(1, 6);
    for (const d of [42, 95, 224, 460]) {
      expect(uToMapDist(mapDistToU(d))).toBeCloseTo(d, 5);
    }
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
