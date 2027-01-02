import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  computeDragLook,
  computeTransitionDuration,
  computeYawPitchFromTo,
  DEFAULT_FOV,
  EYE_POS,
  easeInOutCubic,
  MAX_PITCH,
  MIN_FOV,
  MIN_PITCH,
  OVERVIEW_PITCH,
  OVERVIEW_YAW,
  overviewYaw,
  SCOPE_EYEPIECE_PRESET,
} from './camera';

describe('camera helpers', () => {
  it('turns left when dragging left and clamps pitch within [-88°, +72°]', () => {
    const leftDrag = computeDragLook(0, 0, -100, 0, DEFAULT_FOV);
    expect(leftDrag.yaw).toBeLessThan(0);

    const lookDown = computeDragLook(0, MIN_PITCH, 0, -5000, DEFAULT_FOV);
    expect(lookDown.pitch).toBeCloseTo(MIN_PITCH, 5);

    const lookUp = computeDragLook(0, MAX_PITCH, 0, 5000, DEFAULT_FOV);
    expect(lookUp.pitch).toBeCloseTo(MAX_PITCH, 5);
  });

  it('scales transition duration smoothly with angle/distance and honors reducedMotion', () => {
    const shortDur = computeTransitionDuration(0.2, 0.1, 0, false);
    const farDur = computeTransitionDuration(Math.PI, 0.5, 2.0, false);
    expect(shortDur).toBeGreaterThanOrEqual(600);
    expect(farDur).toBeLessThanOrEqual(1050);
    expect(farDur).toBeGreaterThan(shortDur);
    expect(computeTransitionDuration(Math.PI, 0.5, 2.0, true)).toBe(140);
  });

  it('evaluates easeInOutCubic monotonically at endpoints and midpoint', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(THREE.MathUtils.degToRad(-88)).toBeCloseTo(MIN_PITCH, 6);
  });

  it('positions standing camera near the entrance facing west and supports eyepiece FOV', () => {
    expect(EYE_POS.x).toBe(0);
    expect(EYE_POS.y).toBeCloseTo(1.56, 4);
    expect(EYE_POS.z).toBeCloseTo(2.35, 4);
    expect(OVERVIEW_YAW).toBe(0);
    expect(overviewYaw(16 / 9)).toBe(OVERVIEW_YAW);
    expect(overviewYaw(375 / 812)).toBeCloseTo(0.24, 2);
    expect(overviewYaw(320 / 694)).toBeLessThanOrEqual(0.24);
    expect(OVERVIEW_PITCH).toBeCloseTo(-0.05, 4);
    expect(DEFAULT_FOV).toBe(58);
    expect(SCOPE_EYEPIECE_PRESET.fov).toBeGreaterThanOrEqual(MIN_FOV);
    expect(SCOPE_EYEPIECE_PRESET.pos[0]).toBeGreaterThan(2.5);
    expect(SCOPE_EYEPIECE_PRESET.target[0]).toBeGreaterThan(SCOPE_EYEPIECE_PRESET.pos[0]);
    const lookWest = computeYawPitchFromTo(EYE_POS, new THREE.Vector3(0, 1.35, -1.85));
    expect(Math.abs(lookWest.yaw)).toBeLessThan(0.01);
  });
});
