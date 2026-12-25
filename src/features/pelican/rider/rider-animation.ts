/**
 * Pure animation math for Pelican Ride characters (Step 2).
 *
 * Extracted from `rider-rig.ts` so expression state transitions, volume-preserving
 * squash & stretch, 3-segment scarf wave kinematics, and 0.3s space-gear spring
 * pop-in remain deterministic and unit-tested.
 */

export type RiderExpression = 'normal' | 'happy' | 'star';

export interface ExpressionContext {
  readonly airborne: boolean;
  readonly boosting: boolean;
  readonly turbo: boolean;
  readonly blasting: boolean;
  readonly spaceTransformed: boolean;
  readonly gulpPulse: number;
  readonly celebrating: boolean;
}

export function resolveRiderExpression(ctx: ExpressionContext): RiderExpression {
  if (ctx.spaceTransformed || ctx.blasting || ctx.airborne || ctx.celebrating) {
    return 'star';
  }
  if (ctx.turbo || ctx.boosting || ctx.gulpPulse > 0.14) {
    return 'happy';
  }
  return 'normal';
}

/**
 * 0.3s spring overshoot pop-in curve: `0 -> 1.15 -> 1.0`.
 */
export function computeSpacePopScale(progress01: number): number {
  const t = Math.min(1, Math.max(0, progress01));
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < 0.62) {
    // Smooth ease-out rise from 0 to 1.15 overshoot peak
    const u = t / 0.62;
    const ease = 1 - (1 - u) * (1 - u) * (1 - u);
    return ease * 1.15;
  }
  // Smooth settle from 1.15 back to 1.0
  const u = (t - 0.62) / 0.38;
  const smooth = u * u * (3 - 2 * u);
  return 1.15 - 0.15 * smooth;
}

export interface Vec3Scale {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Volume-preserving squash (landing) & stretch (takeoff) scale triplet.
 * Keeps `x * y * z ≈ 1` for lively Nintendo/anime elasticity.
 */
export function computeVolumePreservingSquash(squash: number, jumpStretch: number): Vec3Scale {
  const clampedSquash = Math.min(1, Math.max(0, squash));
  const clampedStretch = Math.min(1, Math.max(0, jumpStretch));
  const sy = Math.max(0.76, Math.min(1.24, 1 - clampedSquash * 0.2 + clampedStretch * 0.2));
  const invSqrt = 1 / Math.sqrt(sy);
  return { x: invSqrt, y: sy, z: invSqrt };
}

export interface ScarfSegmentAngles {
  readonly pitch: readonly [number, number, number];
  readonly yaw: readonly [number, number, number];
}

/**
 * Computes delayed traveling sine wave angles for `Scarf_1 / Scarf_2 / Scarf_3`.
 * Higher speed lifts the scarf horizontally backward and increases flutter frequency.
 */
export function computeScarfAngles(
  clock: number,
  speed: number,
  steer: number,
  lean: number,
): ScarfSegmentAngles {
  const speedT = Math.min(1, Math.max(0, speed / 28));
  const freq = 4.2 + speedT * 11.5;
  const ampPitch = 0.06 + speedT * 0.18;
  const ampYaw = 0.05 + speedT * 0.14;
  // Base droop when stopped -> lifted flat in airflow at cruising speed
  const baseLift = -0.34 * (1 - speedT) + 0.08 * speedT;
  const turnWhip = -lean * 0.42 - steer * 0.24;

  const p1 = baseLift + Math.sin(clock * freq) * ampPitch * 0.65;
  const p2 = Math.sin(clock * freq - 1.05) * ampPitch * 1.05;
  const p3 = Math.sin(clock * freq - 2.15) * ampPitch * 1.35;

  const y1 = turnWhip * 0.45 + Math.cos(clock * freq * 0.72) * ampYaw * 0.55;
  const y2 = turnWhip * 0.55 + Math.cos(clock * freq * 0.72 - 0.95) * ampYaw * 0.95;
  const y3 = turnWhip * 0.65 + Math.cos(clock * freq * 0.72 - 1.9) * ampYaw * 1.25;

  return {
    pitch: [p1, p2, p3],
    yaw: [y1, y2, y3],
  };
}

export interface HandlebarGripIKInput {
  readonly side: -1 | 1;
  readonly handlebarPos: readonly [number, number, number];
  readonly handlebarYaw: number;
  readonly gripLocalOffset?: readonly [number, number, number];
  readonly bodyPos: readonly [number, number, number];
  readonly bodyPitch: number;
  readonly bodyScale: readonly [number, number, number];
  readonly shoulderInBody: readonly [number, number, number];
  readonly restTipInWing: readonly [number, number, number];
}

export interface HandlebarGripIKResult {
  readonly quaternion: readonly [number, number, number, number];
  readonly scale: number;
  /** Solved grip world position in root (`leanGroup`) space for verification. */
  readonly gripRootPos: readonly [number, number, number];
}

function cross3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function norm3(v: readonly [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-8) return [1, 0, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function mat3ToQuat(
  m00: number,
  m01: number,
  m02: number,
  m10: number,
  m11: number,
  m12: number,
  m20: number,
  m21: number,
  m22: number,
): [number, number, number, number] {
  const trace = m00 + m11 + m22;
  let qx = 0;
  let qy = 0;
  let qz = 0;
  let qw = 1;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (m21 - m12) * s;
    qy = (m02 - m20) * s;
    qz = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  const n = Math.hypot(qx, qy, qz, qw) || 1;
  return [qx / n, qy / n, qz / n, qw / n];
}

/**
 * Closed-form analytic Handlebar Grip IK solver (`B_target * B_rest^T`).
 * Locks left & right wingtips / paws onto the steered handlebar leather grips across ALL
 * riding states (pedaling, hard cornering, airborne jumps, landing squash, rocket blast, launch)
 * with zero detachment and natural dorsal-upward elbow camber.
 */
export function solveHandlebarGripIK(input: HandlebarGripIKInput): HandlebarGripIKResult {
  const gripOff = input.gripLocalOffset ?? [input.side * 0.355, 0.026, 0.09];
  const cosY = Math.cos(input.handlebarYaw);
  const sinY = Math.sin(input.handlebarYaw);

  const gxRoot = input.handlebarPos[0] + gripOff[0] * cosY + gripOff[2] * sinY;
  const gyRoot = input.handlebarPos[1] + gripOff[1];
  const gzRoot = input.handlebarPos[2] - gripOff[0] * sinY + gripOff[2] * cosY;

  // Transform grip target from root (`leanGroup`) space into `Rider_Body` local space
  const dx = gxRoot - input.bodyPos[0];
  const dy = gyRoot - input.bodyPos[1];
  const dz = gzRoot - input.bodyPos[2];

  const cosP = Math.cos(input.bodyPitch);
  const sinP = Math.sin(input.bodyPitch);
  const ux = dx;
  const uy = dy * cosP + dz * sinP;
  const uz = -dy * sinP + dz * cosP;

  const sx = Math.max(0.25, input.bodyScale[0]);
  const sy = Math.max(0.25, input.bodyScale[1]);
  const sz = Math.max(0.25, input.bodyScale[2]);
  const tx = ux / sx;
  const ty = uy / sy;
  const tz = uz / sz;

  const vx = tx - input.shoulderInBody[0];
  const vy = ty - input.shoulderInBody[1];
  const vz = tz - input.shoulderInBody[2];

  const targetLen = Math.hypot(vx, vy, vz);
  const restLen = Math.hypot(
    input.restTipInWing[0],
    input.restTipInWing[1],
    input.restTipInWing[2],
  );
  const scale = Math.min(1.85, Math.max(0.32, targetLen / Math.max(1e-5, restLen)));

  // Orthonormal rest frame: e1 along rest grip vector, e2 dorsal upward
  const e1r = norm3(input.restTipInWing);
  const e3r = norm3(cross3(e1r, [0, 1, 0]));
  const e2r = norm3(cross3(e3r, e1r));

  // Orthonormal target frame: e1 along shoulder->grip vector, dorsal pole angled gently outward
  const e1t = norm3([vx, vy, vz]);
  const dorsalPole = norm3([input.side * 0.34, 0.94, 0.08]);
  const e3t = norm3(cross3(e1t, dorsalPole));
  const e2t = norm3(cross3(e3t, e1t));

  // R = B_target * B_rest^T
  const m00 = e1t[0] * e1r[0] + e2t[0] * e2r[0] + e3t[0] * e3r[0];
  const m01 = e1t[0] * e1r[1] + e2t[0] * e2r[1] + e3t[0] * e3r[1];
  const m02 = e1t[0] * e1r[2] + e2t[0] * e2r[2] + e3t[0] * e3r[2];

  const m10 = e1t[1] * e1r[0] + e2t[1] * e2r[0] + e3t[1] * e3r[0];
  const m11 = e1t[1] * e1r[1] + e2t[1] * e2r[1] + e3t[1] * e3r[1];
  const m12 = e1t[1] * e1r[2] + e2t[1] * e2r[2] + e3t[1] * e3r[2];

  const m20 = e1t[2] * e1r[0] + e2t[2] * e2r[0] + e3t[2] * e3r[0];
  const m21 = e1t[2] * e1r[1] + e2t[2] * e2r[1] + e3t[2] * e3r[1];
  const m22 = e1t[2] * e1r[2] + e2t[2] * e2r[2] + e3t[2] * e3r[2];

  return {
    quaternion: mat3ToQuat(m00, m01, m02, m10, m11, m12, m20, m21, m22),
    scale,
    gripRootPos: [gxRoot, gyRoot, gzRoot],
  };
}
