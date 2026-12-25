import type { SplineFrame } from '../earth-v2/spline-graph';
import type { RoadSurface } from '../earth-v2/spline-schema';

export type Vec3 = [number, number, number];

export interface ChaseCameraInput {
  readonly riderPos: readonly [number, number, number];
  readonly frame: SplineFrame;
  readonly lateralX: number;
  readonly speed: number;
  readonly lean: number;
  readonly boosting: boolean;
  readonly blasting?: boolean;
  readonly surface: RoadSurface;
  /** Signed upcoming curvature (rad/m, +CCW left, -CW right) sampled ahead for corner framing. */
  readonly upcomingCurve?: number;
  /** World-space point along the upcoming curve apex so the camera looks cleanly through turns. */
  readonly aheadPos?: readonly [number, number, number];
}

/**
 * Optional scene obstruction probe from the rider's focus pivot to the desired camera eye.
 * Return the closest hit fraction `t` in `(0, 1)` if geometry blocks the line of sight,
 * or `null` when unobstructed.
 */
export type CameraClearanceProbe = (
  pivot: readonly [number, number, number],
  desiredEye: readonly [number, number, number],
) => number | null;

export interface ChaseCameraState {
  readonly pos: Vec3;
  readonly target: Vec3;
  readonly fov: number;
  readonly distance: number;
  readonly height: number;
  readonly clearanceFraction: number;
  readonly tunnelFactor: number;
}

// Follow proportions: steady road-anchored chase with gentle lateral tracking
const BASE_DISTANCE = 6.8;
const BASE_HEIGHT = 3.05;
const BASE_LOOK_AHEAD = 12.5;
const BASE_LOOK_HEIGHT = 1.25;
const BASE_FOV = 64;
const FOV_DASH_GAIN = 12;

const CAM_FOLLOW = 0.42;
const CAM_AIM = 0.3;

const TUNNEL_DISTANCE = 4.8;
const TUNNEL_HEIGHT = 2.15;
const TUNNEL_LOOK_AHEAD = 9.5;
const TUNNEL_LOOK_HEIGHT = 1.1;
const TUNNEL_FOV_OFFSET = -2;

const BOOST_DISTANCE_BONUS = 1.2;
const VISTA_DISTANCE_BONUS = 1.35;
const VISTA_HEIGHT_BONUS = 0.42;
const VISTA_LOOK_AHEAD_BONUS = 2.4;
const CORNER_CURVE_START = 0.008;
const CORNER_CURVE_FULL = 0.028;
const CORNER_DISTANCE_BONUS = 2.8;
const CORNER_HEIGHT_BONUS = 1.65;
const CORNER_FOV_BONUS = 5.0;
const CORNER_SWING_OUT = 1.45;
const PIVOT_HEIGHT = 1.35;
const RAYCAST_PULL_MARGIN = 0.08;
const MIN_CLEARANCE_FRACTION = 0.32;
const MAX_DT = 0.05;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function expAlpha(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function isVistaFrame(frame: SplineFrame, surface: RoadSurface): boolean {
  if (surface === 'tunnel') return false;
  if (surface === 'bridge' || surface === 'launch') return true;
  return (
    frame.zone === 'beach' ||
    frame.zone === 'flower' ||
    frame.zone === 'balloon' ||
    frame.zone === 'lighthouse' ||
    frame.zone === 'dawn' ||
    frame.zone === 'cloudbridge' ||
    frame.zone === 'canyon'
  );
}

export class AutoChaseCamera {
  readonly pos: Vec3 = [0, BASE_HEIGHT, BASE_DISTANCE];
  readonly target: Vec3 = [0, BASE_LOOK_HEIGHT, -BASE_LOOK_AHEAD];
  fov = BASE_FOV;
  distance = BASE_DISTANCE;
  height = BASE_HEIGHT;
  clearanceFraction = 1;
  tunnelFactor = 0;

  private boostFactor = 0;
  private vistaFactor = 0;
  private cornerFactor = 0;
  private cornerSign = 0;
  private camSide = 0;
  private lastBranchId = '';
  private lastFramePos: Vec3 = [0, 0, 0];
  private branchSmoothTimer = 0;
  private initialized = false;

  private computeDesired(input: ChaseCameraInput): {
    readonly pivot: Vec3;
    readonly eye: Vec3;
    readonly look: Vec3;
    readonly distance: number;
    readonly height: number;
    readonly fov: number;
  } {
    const { riderPos, frame, lateralX, speed, blasting } = input;
    const [tx, ty, tz] = frame.tan;
    const [rx, ry, rz] = frame.right;
    const [ux, uy, uz] = frame.up;

    const hLen = Math.hypot(tx, tz);
    const fx = hLen > 1e-5 ? tx / hLen : 0;
    const fz = hLen > 1e-5 ? tz / hLen : -1;

    // Road-anchored chase camera: anchor on road centerline + damped lateral follow (CAM_FOLLOW=0.42)
    // so steering near road shoulders keeps the horizon calm and readable.
    const centerX = frame.pos[0];
    const centerY = Math.max(frame.pos[1], riderPos[1] - 1.1);
    const centerZ = frame.pos[2];

    const rushRatio = clamp((speed - 20) / 8, 0, blasting ? 1.65 : 1.35);
    const openCorner = this.cornerFactor * (1 - this.tunnelFactor * 0.85);
    const openVista = this.vistaFactor * (1 - this.tunnelFactor);
    const openDist =
      BASE_DISTANCE +
      this.boostFactor * BOOST_DISTANCE_BONUS +
      openVista * VISTA_DISTANCE_BONUS +
      openCorner * CORNER_DISTANCE_BONUS;
    const openFov = BASE_FOV + rushRatio * FOV_DASH_GAIN + openCorner * CORNER_FOV_BONUS;

    const slopeLift = clamp(frame.pitch * 2.0, -0.5, 0.85) * (1 - this.tunnelFactor * 0.7);
    const slopeLookY = clamp(frame.pitch * 4.0, -1.8, 2.0) * (1 - this.tunnelFactor * 0.5);

    const distance = lerp(openDist, TUNNEL_DISTANCE, this.tunnelFactor);
    const height = lerp(
      BASE_HEIGHT + slopeLift + openVista * VISTA_HEIGHT_BONUS + openCorner * CORNER_HEIGHT_BONUS,
      TUNNEL_HEIGHT,
      this.tunnelFactor,
    );
    const lookAhead = lerp(
      BASE_LOOK_AHEAD + openVista * VISTA_LOOK_AHEAD_BONUS,
      TUNNEL_LOOK_AHEAD,
      this.tunnelFactor,
    );
    const lookHeight = lerp(BASE_LOOK_HEIGHT + slopeLookY, TUNNEL_LOOK_HEIGHT, this.tunnelFactor);
    const fov = lerp(openFov, BASE_FOV + TUNNEL_FOV_OFFSET, this.tunnelFactor);

    // Swing slightly to the outside of sharp turns so inner cliff walls never block the apex
    const cornerSwing = this.cornerSign * openCorner * CORNER_SWING_OUT;
    const eyeSide = (this.camSide + cornerSwing) * (1 - this.tunnelFactor * 0.35);
    const lookSide = lateralX * CAM_AIM * (1 - this.tunnelFactor * 0.35);

    const pivot: Vec3 = [riderPos[0], riderPos[1] + PIVOT_HEIGHT, riderPos[2]];

    const eye: Vec3 = [
      centerX - fx * distance + rx * eyeSide + ux * height,
      centerY - ty * distance * 0.4 + ry * eyeSide + uy * height,
      centerZ - fz * distance + rz * eyeSide + uz * height,
    ];

    let lookX = centerX + fx * lookAhead + rx * lookSide;
    let lookY = (frame.pos[1] + riderPos[1]) * 0.5 + ty * lookAhead * 0.45 + lookHeight;
    let lookZ = centerZ + fz * lookAhead + rz * lookSide;

    if (input.aheadPos && openCorner > 0.02) {
      const apexBlend = openCorner * 0.55;
      lookX = lerp(lookX, input.aheadPos[0] + rx * lookSide * 0.5, apexBlend);
      lookY = lerp(lookY, input.aheadPos[1] + lookHeight * 0.85, apexBlend);
      lookZ = lerp(lookZ, input.aheadPos[2] + rz * lookSide * 0.5, apexBlend);
    }

    const look: Vec3 = [lookX, lookY, lookZ];

    return { pivot, eye, look, distance, height, fov };
  }

  /**
   * Front-hero camera for the ready screen:
   * sits ahead of the rider along +tan with a gentle bounded ±18° horizontal sway
   * so the rider's face & front wicker basket always frame cleanly above the bottom picker.
   */
  updateReadyOrbit(
    rawDt: number,
    riderPos: readonly [number, number, number],
    frame: SplineFrame,
    time: number,
    still: boolean,
    snapNow = false,
  ): ChaseCameraState {
    const [tx, ty, tz] = frame.tan;
    const [rx, , rz] = frame.right;
    const hLen = Math.hypot(tx, tz);
    const fx = hLen > 1e-5 ? tx / hLen : 0;
    const fz = hLen > 1e-5 ? tz / hLen : -1;

    // Gentle ±18° (0.314 rad) sway around front-center (+tan); never swings behind the rider
    const swayAngle = still ? 0.14 : Math.sin(time * 0.45) * 0.314;
    const radius = 5.2 + (still ? 0 : Math.sin(time * 0.33) * 0.22);
    const cosA = Math.cos(swayAngle);
    const sinA = Math.sin(swayAngle);

    const dirX = fx * cosA + rx * sinA;
    const dirZ = fz * cosA + rz * sinA;
    const slopeOffset = clamp(ty * radius * 0.6, -0.6, 1.5);
    const eyeY = riderPos[1] + 2.0 + slopeOffset + (still ? 0 : Math.sin(time * 0.27) * 0.14);

    const wantX = riderPos[0] + dirX * radius;
    const wantY = eyeY;
    const wantZ = riderPos[2] + dirZ * radius;

    // Aim at rider head/chest (y + 1.05m) with slight downward offset (-0.30m -> y + 0.75m)
    // so the bike & character sit cleanly above the bottom floating character picks.
    const lookX = riderPos[0];
    const lookY = riderPos[1] + 0.75;
    const lookZ = riderPos[2];

    if (snapNow || !this.initialized) {
      this.pos[0] = wantX;
      this.pos[1] = wantY;
      this.pos[2] = wantZ;
      this.target[0] = lookX;
      this.target[1] = lookY;
      this.target[2] = lookZ;
      this.fov = BASE_FOV;
      this.distance = radius;
      this.height = eyeY - riderPos[1];
      this.clearanceFraction = 1;
      this.tunnelFactor = 0;
      this.camSide = 0;
      this.initialized = true;
      return this.state();
    }

    const dt = clamp(rawDt, 0, MAX_DT);
    const alpha = expAlpha(5.5, dt);
    this.pos[0] += (wantX - this.pos[0]) * alpha;
    this.pos[1] += (wantY - this.pos[1]) * alpha;
    this.pos[2] += (wantZ - this.pos[2]) * alpha;
    this.target[0] += (lookX - this.target[0]) * alpha;
    this.target[1] += (lookY - this.target[1]) * alpha;
    this.target[2] += (lookZ - this.target[2]) * alpha;
    this.fov += (BASE_FOV - this.fov) * expAlpha(5, dt);
    this.distance = radius;
    this.height = eyeY - riderPos[1];
    this.clearanceFraction = 1;

    return this.state();
  }

  /**
   * Original finish celebration camera: orbits smoothly around the rider (360° + front-3/4 rest)
   * while the pelican celebrates finishing the lap.
   */
  updateFinishOrbit(
    rawDt: number,
    riderPos: readonly [number, number, number],
    frame: SplineFrame,
    elapsed: number,
    still: boolean,
  ): ChaseCameraState {
    const [tx, , tz] = frame.tan;
    const [rx, , rz] = frame.right;
    const hLen = Math.hypot(tx, tz);
    const fx = hLen > 1e-5 ? tx / hLen : 0;
    const fz = hLen > 1e-5 ? tz / hLen : -1;

    const u = still ? 1 : clamp(elapsed / 4.6, 0, 1);
    const ease = 1 - (1 - u) ** 3;
    // Start behind (-fx) and sweep 2*PI + 2.3 rad (~front-right 3/4 view)
    const angle = Math.PI + ease * (Math.PI * 2 + 2.3);
    const radius = lerp(BASE_DISTANCE, 5.4, ease);
    const height = lerp(BASE_HEIGHT, 1.9, ease);

    const dirX = fx * Math.cos(angle) + rx * Math.sin(angle);
    const dirZ = fz * Math.cos(angle) + rz * Math.sin(angle);
    const wantX = riderPos[0] + dirX * radius;
    const wantY = riderPos[1] + height;
    const wantZ = riderPos[2] + dirZ * radius;

    const lookX = riderPos[0];
    const lookY = riderPos[1] + 1.05;
    const lookZ = riderPos[2];

    const dt = clamp(rawDt, 0, MAX_DT);
    const alpha = dt > 0 ? expAlpha(6.5, dt) : 1;
    this.pos[0] += (wantX - this.pos[0]) * alpha;
    this.pos[1] += (wantY - this.pos[1]) * alpha;
    this.pos[2] += (wantZ - this.pos[2]) * alpha;
    this.target[0] += (lookX - this.target[0]) * alpha;
    this.target[1] += (lookY - this.target[1]) * alpha;
    this.target[2] += (lookZ - this.target[2]) * alpha;
    this.fov += (BASE_FOV - this.fov) * (dt > 0 ? expAlpha(4.5, dt) : 1);
    this.distance = radius;
    this.height = height;
    this.clearanceFraction = 1;
    return this.state();
  }

  /** Instantly snap camera to behind-rider chase pose. */
  snap(input: ChaseCameraInput, probe?: CameraClearanceProbe): ChaseCameraState {
    this.tunnelFactor = input.surface === 'tunnel' ? 1 : 0;
    this.boostFactor = input.boosting ? 1 : 0;
    this.vistaFactor = isVistaFrame(input.frame, input.surface) ? 1 : 0;
    this.camSide = input.lateralX * CAM_FOLLOW;

    const desired = this.computeDesired(input);
    const hitT = probe ? probe(desired.pivot, desired.eye) : null;
    this.clearanceFraction =
      hitT !== null && Number.isFinite(hitT)
        ? clamp(hitT - RAYCAST_PULL_MARGIN, MIN_CLEARANCE_FRACTION, 1)
        : 1;

    this.pos[0] = lerp(desired.pivot[0], desired.eye[0], this.clearanceFraction);
    this.pos[1] = lerp(desired.pivot[1], desired.eye[1], this.clearanceFraction);
    this.pos[2] = lerp(desired.pivot[2], desired.eye[2], this.clearanceFraction);

    this.target[0] = desired.look[0];
    this.target[1] = desired.look[1];
    this.target[2] = desired.look[2];

    this.distance = desired.distance * this.clearanceFraction;
    this.height = desired.height * this.clearanceFraction;
    this.fov = desired.fov;
    this.lastBranchId = input.frame.branchId;
    this.lastFramePos[0] = input.frame.pos[0];
    this.lastFramePos[1] = input.frame.pos[1];
    this.lastFramePos[2] = input.frame.pos[2];
    this.branchSmoothTimer = 0;
    this.initialized = true;

    return this.state();
  }

  /** Advance smooth automatic follow camera with tunnel and raycast anti-clipping constraints. */
  update(rawDt: number, input: ChaseCameraInput, probe?: CameraClearanceProbe): ChaseCameraState {
    if (!this.initialized) {
      return this.snap(input, probe);
    }

    const dt = clamp(rawDt, 0, MAX_DT);
    if (dt <= 0) return this.state();

    // Preserve exact world-space lateral continuity across fork splits & merges:
    // offset `camSide` by the centerline shift so switching branchId NEVER jolts the camera left/right.
    if (this.lastBranchId !== '' && input.frame.branchId !== this.lastBranchId) {
      const dpx = this.lastFramePos[0] - input.frame.pos[0];
      const dpy = this.lastFramePos[1] - input.frame.pos[1];
      const dpz = this.lastFramePos[2] - input.frame.pos[2];
      const lateralShift =
        dpx * input.frame.right[0] + dpy * input.frame.right[1] + dpz * input.frame.right[2];
      this.camSide = clamp(this.camSide + lateralShift, -16, 16);
      this.branchSmoothTimer = 0.55;
    }
    this.lastBranchId = input.frame.branchId;
    this.lastFramePos[0] = input.frame.pos[0];
    this.lastFramePos[1] = input.frame.pos[1];
    this.lastFramePos[2] = input.frame.pos[2];
    this.branchSmoothTimer = Math.max(0, this.branchSmoothTimer - dt);

    const wantTunnel = input.surface === 'tunnel' ? 1 : 0;
    const wantBoost = input.boosting ? 1 : 0;
    const wantVista = isVistaFrame(input.frame, input.surface) ? 1 : 0;
    const signedCurve =
      input.upcomingCurve !== undefined &&
      Math.abs(input.upcomingCurve) > Math.abs(input.frame.curve)
        ? input.upcomingCurve
        : input.frame.curve;
    const wantCorner = clamp(
      (Math.abs(signedCurve) - CORNER_CURVE_START) / (CORNER_CURVE_FULL - CORNER_CURVE_START),
      0,
      1,
    );
    // +curve is CCW (left turn) -> swing camera right (+1); -curve is CW (right turn) -> swing left (-1)
    const wantCornerSign = wantCorner > 0.05 ? Math.sign(signedCurve) : 0;

    const tunnelRate = wantTunnel > this.tunnelFactor ? 7.5 : 3.2;
    const cornerRate = wantCorner > this.cornerFactor ? 3.2 : 2.0;
    const branchGlide = this.branchSmoothTimer > 0 ? 0.65 : 1;
    this.tunnelFactor += (wantTunnel - this.tunnelFactor) * expAlpha(tunnelRate, dt);
    this.boostFactor += (wantBoost - this.boostFactor) * expAlpha(4.2, dt);
    this.vistaFactor += (wantVista - this.vistaFactor) * expAlpha(1.6, dt);
    this.cornerFactor += (wantCorner - this.cornerFactor) * expAlpha(cornerRate * branchGlide, dt);
    this.cornerSign += (wantCornerSign - this.cornerSign) * expAlpha(3.0 * branchGlide, dt);
    this.camSide += (input.lateralX * CAM_FOLLOW - this.camSide) * expAlpha(4.5 * branchGlide, dt);

    const desired = this.computeDesired(input);

    // Optional raycast anti-clipping: instantaneous inward pull, smooth outward release
    const hitT = probe ? probe(desired.pivot, desired.eye) : null;
    const targetClearance =
      hitT !== null && Number.isFinite(hitT)
        ? clamp(hitT - RAYCAST_PULL_MARGIN, MIN_CLEARANCE_FRACTION, 1)
        : 1;

    if (targetClearance < this.clearanceFraction) {
      this.clearanceFraction = targetClearance;
    } else {
      this.clearanceFraction += (targetClearance - this.clearanceFraction) * expAlpha(4.5, dt);
    }

    const clampedEyeX = lerp(desired.pivot[0], desired.eye[0], this.clearanceFraction);
    const clampedEyeY = lerp(desired.pivot[1], desired.eye[1], this.clearanceFraction);
    const clampedEyeZ = lerp(desired.pivot[2], desired.eye[2], this.clearanceFraction);

    // Track tighter at high speed (turbo / rocket blast) so rider never pulls away from camera
    const speedTighten = Math.max(1, input.speed / 19);
    const posRate = targetClearance < 1 ? 18 : 6.5 * speedTighten * branchGlide;
    const posAlpha = expAlpha(posRate, dt);
    const lookAlpha = expAlpha(9.5 * branchGlide, dt);
    const fovAlpha = expAlpha(5.2, dt);

    this.pos[0] += (clampedEyeX - this.pos[0]) * posAlpha;
    this.pos[1] += (clampedEyeY - this.pos[1]) * posAlpha;
    this.pos[2] += (clampedEyeZ - this.pos[2]) * posAlpha;

    this.target[0] += (desired.look[0] - this.target[0]) * lookAlpha;
    this.target[1] += (desired.look[1] - this.target[1]) * lookAlpha;
    this.target[2] += (desired.look[2] - this.target[2]) * lookAlpha;

    this.fov += (desired.fov - this.fov) * fovAlpha;
    this.distance = desired.distance * this.clearanceFraction;
    this.height = desired.height * this.clearanceFraction;

    return this.state();
  }

  state(): ChaseCameraState {
    return {
      pos: [this.pos[0], this.pos[1], this.pos[2]],
      target: [this.target[0], this.target[1], this.target[2]],
      fov: this.fov,
      distance: this.distance,
      height: this.height,
      clearanceFraction: this.clearanceFraction,
      tunnelFactor: this.tunnelFactor,
    };
  }
}
