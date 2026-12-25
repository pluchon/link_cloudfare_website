import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  computeScarfAngles,
  computeSpacePopScale,
  computeVolumePreservingSquash,
  resolveRiderExpression,
  solveHandlebarGripIK,
} from './rider-animation';

describe('pelican rider Step 2 animation kinematics', () => {
  it('resolves 3-state zero-bone expressions with correct priority', () => {
    const idle = {
      airborne: false,
      boosting: false,
      turbo: false,
      blasting: false,
      spaceTransformed: false,
      gulpPulse: 0,
      celebrating: false,
    };
    expect(resolveRiderExpression(idle)).toBe('normal');
    expect(resolveRiderExpression({ ...idle, boosting: true })).toBe('happy');
    expect(resolveRiderExpression({ ...idle, gulpPulse: 0.4 })).toBe('happy');
    expect(resolveRiderExpression({ ...idle, airborne: true, boosting: true })).toBe('star');
    expect(resolveRiderExpression({ ...idle, blasting: true })).toBe('star');
    expect(resolveRiderExpression({ ...idle, spaceTransformed: true })).toBe('star');
  });

  it('overshoots cleanly to ~1.15 and settles to 1.0 during 0.3s space transform pop-in', () => {
    expect(computeSpacePopScale(0)).toBe(0);
    expect(computeSpacePopScale(0.62)).toBeCloseTo(1.15, 2);
    expect(computeSpacePopScale(1)).toBe(1);
    expect(computeSpacePopScale(0.3)).toBeGreaterThan(0.5);
  });

  it('preserves approximate volume under landing squash and takeoff stretch', () => {
    const land = computeVolumePreservingSquash(0.9, 0);
    expect(land.y).toBeLessThan(1);
    expect(land.x).toBeGreaterThan(1);
    expect(land.x * land.y * land.z).toBeCloseTo(1, 3);

    const jump = computeVolumePreservingSquash(0, 0.9);
    expect(jump.y).toBeGreaterThan(1);
    expect(jump.x).toBeLessThan(1);
    expect(jump.x * jump.y * jump.z).toBeCloseTo(1, 3);
  });

  it('lifts scarf segments and whips outward with speed and turning', () => {
    const still = computeScarfAngles(0, 0, 0, 0);
    const fast = computeScarfAngles(0, 28, 0.6, 0.4);
    expect(fast.pitch[0]).toBeGreaterThan(still.pitch[0]);
    expect(fast.yaw[2]).toBeLessThan(still.yaw[2]);
  });

  it('locks left and right wingtips/paws onto steered handlebar grips under pitch and squash/stretch', () => {
    const handlebarPos: [number, number, number] = [0, 0.96, -0.44];
    const bodyPos: [number, number, number] = [0, 0.9, 0.12];
    const poses = [
      { yaw: 0, pitch: 0, squash: 0, stretch: 0 },
      { yaw: 0.36, pitch: -0.2, squash: 0.85, stretch: 0 },
      { yaw: -0.38, pitch: 0.22, squash: 0, stretch: 0.9 },
    ];
    const rigs: ReadonlyArray<{
      readonly shoulderX: number;
      readonly shoulderY: number;
      readonly shoulderZ: number;
      readonly tipX: number;
      readonly tipY: number;
      readonly tipZ: number;
    }> = [
      { shoulderX: 0.16, shoulderY: 0.25, shoulderZ: -0.09, tipX: 0.53, tipY: 0, tipZ: 0.042 },
      { shoulderX: 0.165, shoulderY: 0.35, shoulderZ: -0.06, tipX: 0.52, tipY: 0, tipZ: 0.028 },
      { shoulderX: 0.19, shoulderY: 0.35, shoulderZ: -0.065, tipX: 0.5, tipY: -0.005, tipZ: 0.03 },
    ];

    for (const rig of rigs) {
      for (const pose of poses) {
        const sq = computeVolumePreservingSquash(pose.squash, pose.stretch);
        const bodyMat = new THREE.Matrix4().compose(
          new THREE.Vector3(...bodyPos),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.pitch, 0, 0)),
          new THREE.Vector3(sq.x, sq.y, sq.z),
        );

        for (const side of [-1, 1] as const) {
          const shoulder: [number, number, number] = [
            side * rig.shoulderX,
            rig.shoulderY,
            rig.shoulderZ,
          ];
          const restTip: [number, number, number] = [side * rig.tipX, rig.tipY, rig.tipZ];
          const solved = solveHandlebarGripIK({
            side,
            handlebarPos,
            handlebarYaw: pose.yaw,
            bodyPos,
            bodyPitch: pose.pitch,
            bodyScale: [sq.x, sq.y, sq.z],
            shoulderInBody: shoulder,
            restTipInWing: restTip,
          });

          const wingMat = new THREE.Matrix4().compose(
            new THREE.Vector3(...shoulder),
            new THREE.Quaternion(...solved.quaternion),
            new THREE.Vector3(solved.scale, solved.scale, solved.scale),
          );
          const worldTip = new THREE.Vector3(...restTip)
            .applyMatrix4(wingMat)
            .applyMatrix4(bodyMat);

          expect(worldTip.x).toBeCloseTo(solved.gripRootPos[0], 3);
          expect(worldTip.y).toBeCloseTo(solved.gripRootPos[1], 3);
          expect(worldTip.z).toBeCloseTo(solved.gripRootPos[2], 3);
        }
      }
    }
  });
});
