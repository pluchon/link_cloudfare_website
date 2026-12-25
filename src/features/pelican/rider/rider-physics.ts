import type { ForkWindow, SpawnPoint, SplineFrame, SplineGraph } from '../earth-v2/spline-graph';
import type { GlideFeature, ZoneSlug } from '../earth-v2/spline-schema';

export interface RiderControls {
  /** Steering input in [-1, 1] (-1 = left, +1 = right). */
  readonly steer: number;
  /** Up-arrow / W / Shift sprint (~28 m/s). */
  readonly dash?: boolean;
  /** Hold Space turbo (~34 m/s, faster boost drain). */
  readonly turbo?: boolean;
  /** Alias for `dash` retained for backwards compatibility. */
  readonly boost?: boolean;
}

export type RiderEvent =
  | 'takeoff'
  | 'land'
  | 'branch'
  | 'merge'
  | 'boost'
  | 'dash'
  | 'turbo'
  | 'overdrive'
  | 'blast'
  | 'spring'
  | 'pad'
  | 'rail_bounce'
  | 'rescue';

export interface RiderSnapshot {
  readonly branchId: string;
  readonly s: number;
  readonly x: number;
  readonly y: number;
  readonly worldPos: readonly [number, number, number];
  readonly v: number;
  readonly vy: number;
  readonly heading: number;
  readonly worldYaw: number;
  readonly pitch: number;
  readonly lean: number;
  readonly grounded: boolean;
  readonly dashing: boolean;
  readonly turbo: boolean;
  readonly overdrive: boolean;
  readonly boosting: boolean;
  readonly rushing: boolean;
  readonly boostEnergy: number;
  readonly surge: number;
  readonly fever: number;
  readonly blast: number;
  readonly magnet: number;
  readonly rescue: number;
  readonly waterRescue: boolean;
  readonly suspensionOffset: number;
  readonly spin: number;
  readonly squash: number;
  readonly steer: number;
  readonly zone: ZoneSlug;
  readonly surface: SplineFrame['surface'];
  readonly distanceTraveled: number;
  readonly laps: number;
}

const CRUISE_SPEED = 16;
const DASH_SPEED = 22.5;
const FEVER_SPEED = 24.5;
const TURBO_SPEED = 27;
const OVERDRIVE_SPEED = 31;
const SURGE_SPEED = 33.5;
const BLAST_SPEED = 36.5;
const MIN_SPEED = 8.5;
const MAX_SPEED = 36.5;

const ACCEL_CRUISE = 1.5;
const ACCEL_DASH = 2.6;
const ACCEL_FEVER = 3.1;
const ACCEL_TURBO = 3.5;
const ACCEL_OVERDRIVE = 4.2;
const ACCEL_SURGE = 4.8;
const ACCEL_BLAST = 5.4;
const COAST_DECAY_GROUND = 1.15;
const COAST_DECAY_AIR = 0.35;
const SLOPE_INFLUENCE = 0.4;

const DASH_SECONDS = 14.5;
const TURBO_DRAIN_MULT = 1.85;
const OVERDRIVE_HOLD_SECONDS = 1.35;
const OVERDRIVE_DRAIN_MULT = 2.65;
const BOOST_REGEN_RATE = 0.165;
const BOOST_MIN_START = 0.08;

const BLAST_SECONDS = 3.0;
const FEVER_SECONDS = 10.5;
const MAGNET_SECONDS = 12.5;
const SURGE_SECONDS = 2.4;

const MAX_LEAN = 0.56;
const LEAN_LIMIT = 0.72;
const LEAN_STIFF = 135;
const LEAN_DAMP = 11.5;
const TURN_GAIN = 2.85;
const SLIDE = 19.0;
const CURVE_DRIFT = 0.075;
const HEADING_RETURN = 2.4;
const HEADING_RETURN_FREE = 5.0;
const MAX_HEADING = 0.62;
const AIR_STEER_GRIP = 0.42;

// Classic snappy arcade gravity
const GRAVITY = 19;

// Off-road allowance on ground vs strict edge air-wall on bridges & tunnels
const SHOULDER_WIDTH = 4.8;
const BRIDGE_EDGE_INSET = 0.35;
const SHOULDER_SPEED_DRAG = 0.78;
const SHOULDER_INWARD_TORQUE = 0.55;
const SHOULDER_INWARD_SLIDE = 2.0;
const AIR_LATERAL_MARGIN = 4.8;

const RESCUE_DROP_LIMIT = 14;
const RESCUE_WATER_Y = -1.5;
const RESCUE_DURATION = 1.2;
const RESCUE_RESUME_SPEED = 13;

const BRANCH_ENTRY_LEAD = 1.8;
const BRANCH_ENTRY_TRAIL = 34;
const BRANCH_ENTRY_THRESHOLD = 1.65;
const FORK_HINT_LEAD = 30;
const FORK_HINT_TRAIL = 10;

const MAX_DT = 0.05;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function wobble(t: number): number {
  return (Math.sin(t * 1.7 + 1.3) + 0.6 * Math.sin(t * 3.1) + 0.4 * Math.sin(t * 5.3 + 0.7)) * 0.5;
}

export class PelicanRiderPhysics {
  readonly graph: SplineGraph;

  branchId = 'main';
  s = 0;
  /** Signed lateral offset from road centerline in meters (+right, -left). */
  x = 0;
  /** World vertical elevation Y in meters. */
  y = 0;
  /** Forward speed in m/s. */
  v = CRUISE_SPEED * 0.55;
  /** Vertical speed in m/s. */
  vy = 0;
  /** Heading offset relative to road tangent in radians (+right, -left). */
  heading = 0;
  /** Bike roll lean angle in radians (+right, -left). */
  lean = 0;
  leanVel = 0;
  grounded = true;
  dashing = false;
  turbo = false;
  /** True after sustaining Space turbo past `OVERDRIVE_HOLD_SECONDS` (faster than turbo, strictly < rocket). */
  overdrive = false;
  boosting = false;
  boostEnergy = 1;
  /** Boost pad surge timer (seconds). */
  surge = 0;
  /** Chili fever timer (seconds): infinite boost + speed bonus. */
  fever = 0;
  /** Rocket super-blast timer (seconds): 46 m/s rush. */
  blast = 0;
  /** Fish magnet pull timer (seconds). */
  magnet = 0;
  /** Remaining automatic wing-rescue seconds (> 0 while swooping back to road). */
  rescue = 0;
  /** True when active rescue was triggered by splashing off a cliff into the sea. */
  waterRescue = false;
  /** Vertical frame shock-absorber compression offset in meters (<= 0 on landing impact). */
  suspensionOffset = 0;
  /** Accumulated distance for wheel spin & pedaling animation. */
  spin = 0;
  /** Landing/bump squash compression in [0, 1]. */
  squash = 0;
  /** Last applied steering input for handlebar animation. */
  lastSteer = 0;
  /** Current projected road deck elevation directly under the rider. */
  groundY = 0;
  /** Active fork approach hint when nearing a Y-branch split on `main`. */
  forkHint: ForkWindow | null = null;
  distanceTraveled = 0;
  laps = 0;

  readonly worldPos: [number, number, number] = [0, 0, 0];
  readonly frame: SplineFrame;

  private clock = 0;
  private turboHoldTime = 0;
  private branchCooldown = 0;
  private railBounceCooldown = 0;
  private suspensionVel = 0;
  private readonly featureCooldowns = new Map<string, number>();
  private readonly emit: (event: RiderEvent) => void;

  private lastSafeBranchId = 'main';
  private lastSafeS = 0;
  private rescueStartS = 0;
  private rescueTargetS = 0;
  private rescueStartX = 0;
  private rescueStartY = 0;
  private rescueTargetY = 0;
  private rescueBranchId = 'main';

  constructor(graph: SplineGraph, emit: (event: RiderEvent) => void = () => {}) {
    this.graph = graph;
    this.emit = emit;
    this.frame = graph.sample('main', 0);
    const defaultSlug = graph.findZoneBySlug('beach')?.slug ?? graph.getZones()[0]?.slug ?? 'beach';
    this.reset(graph.spawnForZone(defaultSlug));
  }

  /** True whenever sprinting, turboing, overdriving, in chili fever, on a boost pad surge, or riding a rocket blast. */
  get rushing(): boolean {
    return (
      this.dashing ||
      this.turbo ||
      this.overdrive ||
      this.fever > 0 ||
      this.surge > 0 ||
      this.blast > 0
    );
  }

  /**
   * Place the rider cleanly at a zone slug, canonical SpawnPoint, or custom branch/s coordinate.
   */
  reset(
    target?:
      | ZoneSlug
      | SpawnPoint
      | { readonly branchId?: string; readonly s?: number; readonly x?: number },
  ): void {
    let branchId = 'main';
    let s = 0;
    let lateralX = 0;

    if (typeof target === 'string') {
      const spawn = this.graph.spawnForZone(target);
      branchId = spawn.branchId;
      s = spawn.s;
    } else if (target && 'frame' in target) {
      branchId = target.branchId;
      s = target.s;
    } else if (target) {
      branchId = target.branchId ?? 'main';
      s = target.s ?? 0;
      lateralX = target.x ?? 0;
    } else {
      const defaultSlug =
        this.graph.findZoneBySlug('beach')?.slug ?? this.graph.getZones()[0]?.slug ?? 'beach';
      const spawn = this.graph.spawnForZone(defaultSlug);
      branchId = spawn.branchId;
      s = spawn.s;
    }

    this.branchId = branchId;
    this.s = branchId === 'main' ? this.graph.wrapS(s) : s;
    this.x = lateralX;
    this.graph.sample(this.branchId, this.s, this.frame);

    this.y = this.frame.pos[1];
    this.groundY = this.y;
    this.v = CRUISE_SPEED * 0.55;
    this.vy = 0;
    this.heading = 0;
    this.lean = 0;
    this.leanVel = 0;
    this.grounded = true;
    this.dashing = false;
    this.turbo = false;
    this.overdrive = false;
    this.boosting = false;
    this.boostEnergy = 1;
    this.surge = 0;
    this.fever = 0;
    this.blast = 0;
    this.magnet = 0;
    this.rescue = 0;
    this.waterRescue = false;
    this.suspensionOffset = 0;
    this.suspensionVel = 0;
    this.spin = 0;
    this.squash = 0;
    this.lastSteer = 0;
    this.forkHint = null;
    this.distanceTraveled = 0;
    this.laps = 0;
    this.clock = 0;
    this.turboHoldTime = 0;
    this.branchCooldown = 0;
    this.railBounceCooldown = 0;
    this.lastSafeBranchId = this.branchId;
    this.lastSafeS = this.s;
    this.featureCooldowns.clear();

    this.syncWorldPos();
  }

  /**
   * Seamlessly transfer full momentum, lateral offset, world yaw & active power-up timers
   * from an outgoing island's physics onto this island's `SplineGraph` (e.g. at the 350m Sea Bridge midpoint).
   */
  adoptHandoffFrom(prev: PelicanRiderPhysics, hintMainS = 40): void {
    const oldWorldYaw = prev.worldYaw;
    const proj = this.graph.projectNear(
      'main',
      hintMainS,
      prev.worldPos[0],
      prev.worldPos[1],
      prev.worldPos[2],
      180,
    );
    this.branchId = 'main';
    this.s = proj.s;
    this.graph.sample('main', this.s, this.frame);
    const dx = prev.worldPos[0] - this.frame.pos[0];
    const dz = prev.worldPos[2] - this.frame.pos[2];
    this.x = dx * this.frame.right[0] + dz * this.frame.right[2];
    this.y = prev.grounded ? this.frame.pos[1] : prev.y;
    this.groundY = this.frame.pos[1];

    this.v = prev.v;
    this.vy = prev.vy;
    this.heading = clamp(wrapAngle(this.frame.yaw - oldWorldYaw), -MAX_HEADING, MAX_HEADING);
    this.lean = prev.lean;
    this.leanVel = prev.leanVel;
    this.grounded = prev.grounded;
    this.dashing = prev.dashing;
    this.turbo = prev.turbo;
    this.overdrive = prev.overdrive;
    this.boosting = prev.boosting;
    this.boostEnergy = prev.boostEnergy;
    this.surge = prev.surge;
    this.fever = prev.fever;
    this.blast = prev.blast;
    this.magnet = prev.magnet;
    this.spin = prev.spin;
    this.squash = prev.squash;
    this.suspensionOffset = prev.suspensionOffset;
    this.lastSteer = prev.lastSteer;
    this.distanceTraveled = prev.distanceTraveled;
    this.laps = 0;
    this.lastSafeBranchId = 'main';
    this.lastSafeS = this.s;
    this.syncWorldPos();
  }

  /** Refill boost gauge (energy canister = 1.0, fish = small top-up). */
  refillBoost(amount = 1): void {
    this.boostEnergy = clamp(this.boostEnergy + amount, 0, 1);
  }

  /** Chili fever: 8s infinite boost tank + extra speed. */
  igniteFever(): void {
    this.fever = FEVER_SECONDS;
    this.boostEnergy = 1;
  }

  /** Rocket super-blast: 3.2s cyan 46 m/s speed rush. */
  launchRocket(): void {
    this.blast = BLAST_SECONDS;
    this.emit('blast');
  }

  /** Fish magnet: 8s magnetic pull drawing nearby fish cleanly to the pelican. */
  activateMagnet(): void {
    this.magnet = MAGNET_SECONDS;
  }

  /** Road boost strip: 1.9s surge speed without draining boost gauge. */
  triggerPad(): void {
    if (this.surge < SURGE_SECONDS - 0.5) {
      this.emit('pad');
    }
    this.surge = SURGE_SECONDS;
  }

  /** Bouncy spring pad: crisp arcade vertical bounce into overhead fish/ring arcs. */
  triggerSpring(launchVy = 13.5): void {
    this.vy = Math.max(this.vy, launchVy);
    this.v = Math.max(this.v, DASH_SPEED);
    this.grounded = false;
    this.emit('spring');
  }

  /** Gentle knockback on minor road obstacles (no HP loss or fatal crash). */
  bump(side: number): void {
    const dir = side >= 0 ? 1 : -1;
    if (this.blast <= 0) {
      this.v = Math.max(MIN_SPEED, this.v * 0.82);
      this.dashing = false;
      this.turbo = false;
      this.overdrive = false;
      this.turboHoldTime = 0;
      this.boosting = false;
    }
    this.leanVel += dir * 2.4;
    this.squash = Math.max(this.squash, 0.65);
  }

  /** Speed & boost reward when passing through golden wind rings (strictly capped, never stacking above active tier). */
  boostRing(speedBonus = 2.0): void {
    const cap = this.blast > 0 ? BLAST_SPEED : SURGE_SPEED;
    this.v = clamp(Math.max(this.v, Math.min(this.v + speedBonus, cap)), MIN_SPEED, MAX_SPEED);
    this.surge = Math.max(this.surge, 0.85);
    this.boostEnergy = clamp(this.boostEnergy + 0.16, 0, 1);
  }

  get worldYaw(): number {
    // SplineFrame.yaw is CCW (+left); Rider.heading is +right, so worldYaw = yaw - heading.
    return this.frame.yaw - this.heading;
  }

  snapshot(): RiderSnapshot {
    return {
      branchId: this.branchId,
      s: this.s,
      x: this.x,
      y: this.y,
      worldPos: [this.worldPos[0], this.worldPos[1], this.worldPos[2]],
      v: this.v,
      vy: this.vy,
      heading: this.heading,
      worldYaw: this.worldYaw,
      pitch: this.frame.pitch,
      lean: this.lean,
      grounded: this.grounded,
      dashing: this.dashing,
      turbo: this.turbo,
      overdrive: this.overdrive,
      boosting: this.boosting,
      rushing: this.rushing,
      boostEnergy: this.boostEnergy,
      surge: this.surge,
      fever: this.fever,
      blast: this.blast,
      magnet: this.magnet,
      rescue: this.rescue,
      waterRescue: this.waterRescue,
      suspensionOffset: this.suspensionOffset,
      spin: this.spin,
      squash: this.squash,
      steer: this.lastSteer,
      zone: this.frame.zone,
      surface: this.frame.surface,
      distanceTraveled: this.distanceTraveled,
      laps: this.laps,
    };
  }

  private syncWorldPos(): void {
    this.worldPos[0] = this.frame.pos[0] + this.frame.right[0] * this.x;
    this.worldPos[1] = this.y;
    this.worldPos[2] = this.frame.pos[2] + this.frame.right[2] * this.x;
  }

  private tickCooldowns(dt: number): void {
    this.branchCooldown = Math.max(0, this.branchCooldown - dt);
    this.railBounceCooldown = Math.max(0, this.railBounceCooldown - dt);
    for (const [id, remaining] of this.featureCooldowns) {
      const next = remaining - dt;
      if (next <= 0) this.featureCooldowns.delete(id);
      else this.featureCooldowns.set(id, next);
    }
  }

  private startRescue(isWater = false): void {
    this.rescueBranchId = this.lastSafeBranchId;
    this.rescueTargetS = this.lastSafeS;
    this.rescueStartS = this.s;
    this.rescueStartX = this.x;
    this.rescueStartY = isWater ? Math.max(-0.15, Math.min(this.y, 0.25)) : this.y;
    this.waterRescue = isWater;

    const landingFrame = this.graph.sample(this.rescueBranchId, this.rescueTargetS);
    this.rescueTargetY = landingFrame.pos[1];
    this.rescue = RESCUE_DURATION;
    this.grounded = false;
    this.dashing = false;
    this.turbo = false;
    this.overdrive = false;
    this.turboHoldTime = 0;
    this.boosting = false;
    this.surge = 0;
    this.blast = 0;
    this.vy = 0;
    this.emit('rescue');
  }

  private stepRescue(dt: number): void {
    this.rescue = Math.max(0, this.rescue - dt);
    const u = 1 - this.rescue / RESCUE_DURATION;

    if (this.waterRescue && u < 0.36) {
      // Cute 0.43s water splash & paddling bob before pelican lifts back onto the safe road
      this.y = this.rescueStartY + Math.sin(u * Math.PI * 8.5) * 0.14;
      this.lean = Math.sin(u * Math.PI * 11) * 0.16;
      this.leanVel = 0;
      this.spin += 6.5 * dt;
      this.syncWorldPos();
      return;
    }

    const flightU = this.waterRescue ? clamp((u - 0.36) / 0.64, 0, 1) : u;
    const ease = flightU * flightU * (3 - 2 * flightU);

    if (this.rescueBranchId === 'main' && this.branchId === 'main') {
      const delta = this.graph.signedDeltaMain(this.rescueStartS, this.rescueTargetS);
      this.s = this.graph.wrapS(this.rescueStartS + delta * ease);
    } else {
      this.branchId = this.rescueBranchId;
      this.s = this.rescueStartS + (this.rescueTargetS - this.rescueStartS) * ease;
    }

    this.x = this.rescueStartX * (1 - ease);
    this.graph.sample(this.branchId, this.s, this.frame);

    const arcPeak = Math.max(this.rescueStartY, this.rescueTargetY) + 3.0;
    const baseLineY = this.rescueStartY + (this.rescueTargetY - this.rescueStartY) * ease;
    const arcLift = Math.sin(flightU * Math.PI) * Math.max(1.6, arcPeak - baseLineY);
    this.y = baseLineY + arcLift;

    this.lean += (0 - this.lean) * Math.min(1, dt * 6);
    this.leanVel = 0;
    this.heading += (0 - this.heading) * Math.min(1, dt * 6);
    this.spin += 4 * dt;
    this.groundY = this.frame.pos[1];
    this.syncWorldPos();

    if (this.rescue <= 0) {
      this.branchId = this.rescueBranchId;
      this.s = this.rescueTargetS;
      this.x = 0;
      this.waterRescue = false;
      this.graph.sample(this.branchId, this.s, this.frame);
      this.y = this.frame.pos[1];
      this.groundY = this.y;
      this.v = RESCUE_RESUME_SPEED;
      this.vy = 0;
      this.grounded = true;
      this.squash = 0.45;
      this.suspensionVel = -1.1;
      this.syncWorldPos();
      this.emit('land');
    }
  }

  private checkRamps(halfWidth: number): void {
    const features = this.graph.getGlideFeatures();
    for (let i = 0; i < features.length; i += 1) {
      const feature = features[i];
      if (feature?.kind !== 'ramp') continue;
      this.tryRamp(feature, halfWidth);
    }
  }

  private tryRamp(feature: GlideFeature, halfWidth: number): void {
    if (feature.branchId !== this.branchId) return;
    if (this.featureCooldowns.has(feature.id)) return;
    if (!this.grounded && this.vy > 3) return;

    const alongDist =
      this.branchId === 'main'
        ? Math.abs(this.graph.signedDeltaMain(this.s, feature.s))
        : Math.abs(this.s - feature.s);

    const triggerDist = Math.min(feature.radius, 3.2);
    if (alongDist <= triggerDist && Math.abs(this.x) <= halfWidth + 1.5) {
      // Crisp arcade jump impulse under GRAVITY = 19 m/s^2 right on the visible spring pad
      const launchVy = clamp(feature.lift * 1.05, 9.8, 14.5);
      this.vy = Math.max(this.vy, launchVy);
      this.v = Math.max(this.v, DASH_SPEED);
      this.grounded = false;
      this.featureCooldowns.set(feature.id, 2.2);
      this.emit('takeoff');
    }
  }

  step(rawDt: number, controls: RiderControls): void {
    const dt = clamp(rawDt, 0, MAX_DT);
    if (dt <= 0) return;

    this.clock += dt;
    this.squash += (0 - this.squash) * Math.min(1, dt * 9);
    const suspAcc = -155 * this.suspensionOffset - 19.5 * this.suspensionVel;
    this.suspensionVel += suspAcc * dt;
    this.suspensionOffset = clamp(this.suspensionOffset + this.suspensionVel * dt, -0.24, 0.08);
    this.tickCooldowns(dt);

    if (this.rescue > 0) {
      this.stepRescue(dt);
      return;
    }

    this.graph.sample(this.branchId, this.s, this.frame);
    const halfWidth = this.frame.width * 0.5;
    const absX = Math.abs(this.x);
    const steer = clamp(controls.steer, -1, 1);
    this.lastSteer = steer;

    // Detect physically adjacent fork/branch road decks so players can freely change their mind
    // across a 35m fork apron or narrow divider without shoulder drag or air-walls fighting them.
    const adjacentDeck = this.graph.findAdjacentDeck(this.branchId, this.s, this.x, steer);
    const maxFacingGap = adjacentDeck?.inForkApron ? 14.5 : 4.2;
    const facingAdjacentDeck =
      adjacentDeck !== null &&
      adjacentDeck.edgeGap <= maxFacingGap &&
      (Math.sign(this.x) === adjacentDeck.side ||
        (absX < 0.25 && Math.sign(steer) === adjacentDeck.side));

    if (this.grounded && absX <= halfWidth * 0.9) {
      this.lastSafeBranchId = this.branchId;
      this.lastSafeS = this.s;
    }

    // 3-zone smooth arcade lateral model:
    // Zone 1: |x| <= halfWidth (free paved road)
    // Zone 2: halfWidth < |x| <= halfWidth + 2.4 (soft shoulder: mild drag + progressive inward torque)
    // Zone 3: |x| >= halfWidth + 2.4 (outer cushion: critically-damped cancellation of outward velocity only)
    const shoulderOvershoot = Math.max(0, absX - halfWidth);
    const shoulderRatio =
      this.grounded && !facingAdjacentDeck ? clamp(shoulderOvershoot / SHOULDER_WIDTH, 0, 1) : 0;
    const onShoulder = shoulderRatio > 0;

    // Power-up timers
    this.fever = Math.max(0, this.fever - dt);
    this.magnet = Math.max(0, this.magnet - dt);
    this.blast = Math.max(0, this.blast - dt);
    this.surge = Math.max(0, this.surge - dt);

    // Classic two-tier Sprint (↑) + Hold Space Turbo
    const wantTurbo = Boolean(controls.turbo);
    const wantDash = Boolean(controls.dash || controls.boost || wantTurbo);
    if (wantDash && !this.dashing && this.boostEnergy > BOOST_MIN_START) {
      this.dashing = true;
      if (!wantTurbo) {
        this.emit('dash');
        this.emit('boost');
      }
    }
    if (!wantDash || this.boostEnergy <= 0) {
      this.dashing = false;
    }

    const nextTurbo = this.dashing && wantTurbo;
    if (nextTurbo && !this.turbo) {
      this.emit('turbo');
      this.emit('boost');
    }
    this.turbo = nextTurbo;
    if (this.turbo) {
      this.turboHoldTime += dt;
    } else {
      this.turboHoldTime = 0;
    }
    const nextOverdrive = this.turbo && this.turboHoldTime >= OVERDRIVE_HOLD_SECONDS;
    if (nextOverdrive && !this.overdrive) {
      this.emit('overdrive');
    }
    this.overdrive = nextOverdrive;
    this.boosting = this.dashing || this.turbo || this.overdrive;

    if (this.fever > 0) {
      this.boostEnergy = 1;
    } else if (this.blast > 0) {
      this.boostEnergy = Math.min(1, this.boostEnergy + dt * BOOST_REGEN_RATE);
    } else if (this.dashing) {
      const mult = this.overdrive ? OVERDRIVE_DRAIN_MULT : this.turbo ? TURBO_DRAIN_MULT : 1;
      const drain = (dt / DASH_SECONDS) * mult;
      this.boostEnergy = Math.max(0, this.boostEnergy - drain);
    } else {
      this.boostEnergy = Math.min(1, this.boostEnergy + dt * BOOST_REGEN_RATE);
    }

    // Strict non-stacking speed hierarchy:
    // Rocket (46) > Boost Pad (42.5) > Overdrive (39) > Turbo (34) > Chili Fever (31) > Dash (28.5) > Cruise (20).
    // When a higher-tier effect ends, targetSpeed naturally falls back to whatever active control/effect remains.
    let targetSpeed = CRUISE_SPEED;
    let accelRate = ACCEL_CRUISE;
    if (this.blast > 0) {
      targetSpeed = BLAST_SPEED;
      accelRate = ACCEL_BLAST;
    } else if (this.surge > 0) {
      targetSpeed = SURGE_SPEED;
      accelRate = ACCEL_SURGE;
    } else if (this.overdrive) {
      targetSpeed = OVERDRIVE_SPEED;
      accelRate = ACCEL_OVERDRIVE;
    } else if (this.turbo) {
      targetSpeed = TURBO_SPEED;
      accelRate = ACCEL_TURBO;
    } else if (this.fever > 0) {
      targetSpeed = FEVER_SPEED;
      accelRate = ACCEL_FEVER;
    } else if (this.dashing) {
      targetSpeed = DASH_SPEED;
      accelRate = ACCEL_DASH;
    }
    if (onShoulder && this.blast <= 0) {
      targetSpeed *= 1 - (1 - SHOULDER_SPEED_DRAG) * shoulderRatio;
    }
    // Asymmetric response: accelerate crisply up to targetSpeed, but NEVER slam brakes
    // when already moving faster (e.g. picking up a boost pad/chili/ring after a rocket or jump).
    const speedRate =
      targetSpeed >= this.v ? accelRate : this.grounded ? COAST_DECAY_GROUND : COAST_DECAY_AIR;
    this.v += (targetSpeed - this.v) * speedRate * dt;
    if (this.grounded) {
      this.v -= 9.8 * Math.sin(this.frame.pitch) * SLOPE_INFLUENCE * dt;
    }
    this.v = clamp(this.v, MIN_SPEED, MAX_SPEED);

    // Responsive arcade steering on tight 3D curves:
    // SplineFrame.curve is +CCW (left); invert so rightCurve > 0 means road bends right.
    // Separate visual banking (`curveLean`) from player steering (`playerLean`) so curves
    // NEVER pull the rider inward on zero input or bias left vs right cornering.
    const rightCurve = -this.frame.curve;
    const curveLean = clamp(rightCurve * this.v * 0.16, -0.28, 0.28);
    const desiredLean = clamp(steer * MAX_LEAN + curveLean, -MAX_LEAN * 1.15, MAX_LEAN * 1.15);
    const roadShake = this.grounded
      ? 0.35 + (this.v / TURBO_SPEED) * 0.7 + shoulderRatio * 1.4
      : 0.15;
    const leanAcc =
      LEAN_STIFF * (desiredLean - this.lean) -
      LEAN_DAMP * this.leanVel +
      wobble(this.clock * (1 + shoulderRatio * 1.5)) * roadShake;
    this.leanVel += leanAcc * dt;
    this.lean = clamp(this.lean + this.leanVel * dt, -LEAN_LIMIT, LEAN_LIMIT);

    // Snappy symmetric arcade cornering + progressive Zone 2 shoulder inward guide-back
    const grip = this.grounded ? 1 : AIR_STEER_GRIP;
    const playerLean = this.lean - curveLean;
    const turn = (Math.tan(playerLean) * 9.8 * TURN_GAIN * grip) / Math.max(this.v, 10);
    const forward = (this.v * Math.cos(this.heading)) / Math.max(0.65, 1 - rightCurve * this.x);
    const shoulderTorque = onShoulder
      ? -Math.sign(this.x) * SHOULDER_INWARD_TORQUE * shoulderRatio
      : 0;
    const settle = Math.abs(steer) < 0.05 ? HEADING_RETURN_FREE : HEADING_RETURN;
    this.heading +=
      (turn + shoulderTorque - rightCurve * forward * CURVE_DRIFT - settle * this.heading) * dt;
    this.heading = clamp(this.heading, -MAX_HEADING, MAX_HEADING);

    const ds = forward * dt;
    const slide = playerLean * SLIDE * grip;
    const shoulderNudge = onShoulder
      ? -Math.sign(this.x) * SHOULDER_INWARD_SLIDE * shoulderRatio
      : 0;
    let lateralVel = this.v * Math.sin(this.heading) + slide + shoulderNudge;

    // Surface-aware outer boundary & guardrail physics:
    // - Bridges & tunnels: elastic guardrail bounce-back + smooth tangential forward glide
    // - Coastal sea-cliffs: riding off the oceanward cliff shoulder drops into the sea -> cute 1.2s bubble rescue
    // - Normal inland ground: soft verge cushion up to halfWidth + 4.8m
    // - 35m Fork Apron: opens completely across the shared paved apron onto the adjacent deck
    const isConfinedDeck = this.frame.surface === 'bridge' || this.frame.surface === 'tunnel';
    const isCoastalCliffZone =
      !isConfinedDeck &&
      (this.frame.zone === 'beach' ||
        this.frame.zone === 'palm' ||
        this.frame.zone === 'lighthouse') &&
      this.frame.pos[1] <= 9.5;
    const outwardDot =
      this.frame.pos[0] * this.frame.right[0] + this.frame.pos[2] * this.frame.right[2];
    const oceanSide = outwardDot >= 0 ? 1 : -1;
    const onOceanCliffSide = isCoastalCliffZone && Math.sign(this.x || lateralVel) === oceanSide;

    const baseOuterLimit = isConfinedDeck
      ? Math.max(1.5, halfWidth - BRIDGE_EDGE_INSET)
      : onOceanCliffSide
        ? halfWidth + SHOULDER_WIDTH + 3.0
        : this.grounded
          ? halfWidth + SHOULDER_WIDTH
          : halfWidth + AIR_LATERAL_MARGIN;
    const maxCrossingGap = adjacentDeck?.inForkApron ? 14.5 : 4.6;
    const crossingTowardAdjacent =
      adjacentDeck !== null &&
      adjacentDeck.edgeGap <= maxCrossingGap &&
      (Math.sign(this.x) === adjacentDeck.side || Math.sign(lateralVel) === adjacentDeck.side);
    const outerLimit = crossingTowardAdjacent
      ? Math.max(baseOuterLimit, halfWidth + Math.max(SHOULDER_WIDTH, adjacentDeck.edgeGap + 7.5))
      : baseOuterLimit;

    const projectedX = this.x + lateralVel * dt;
    if (
      isConfinedDeck &&
      !crossingTowardAdjacent &&
      Math.abs(projectedX) >= outerLimit &&
      Math.sign(lateralVel) === Math.sign(projectedX)
    ) {
      // Elastic guardrail bounce-back + tangential glide (zero sticky freeze or clipping)
      const wallSide = Math.sign(projectedX) || 1;
      this.x = wallSide * Math.max(0, outerLimit - 0.06);
      lateralVel = -wallSide * Math.max(2.2, Math.abs(lateralVel) * 0.54);
      this.x += lateralVel * dt;
      this.heading = -wallSide * Math.max(0.06, Math.abs(this.heading) * 0.45);
      this.v = Math.max(MIN_SPEED, this.v * 0.95);
      this.leanVel -= wallSide * 2.1;
      this.squash = Math.max(this.squash, 0.24);
      if (this.railBounceCooldown <= 0) {
        this.railBounceCooldown = 0.26;
        this.emit('rail_bounce');
      }
    } else {
      if (absX >= outerLimit && Math.sign(lateralVel) === Math.sign(this.x)) {
        lateralVel = 0;
      }
      this.x += lateralVel * dt;
      if (Math.abs(this.x) > outerLimit) {
        this.x = Math.sign(this.x) * outerLimit;
        if (Math.sign(this.heading) === Math.sign(this.x)) {
          // Gentle critically-damped outward heading decay (no violent freeze or bounce)
          this.heading *= Math.exp(-dt * 4.5);
        }
      }
    }
    this.spin += this.v * dt;

    // Unified 3D adjacent-deck handoff: lets the rider seamlessly pick a branch OR change
    // their mind at ANY point while two road decks remain physically reachable (no lock-out).
    // Preserves world-space yaw (`newYaw - newHeading === oldYaw - oldHeading`) on every switch!
    if (this.branchCooldown <= 0) {
      const adjacentAfter = this.graph.findAdjacentDeck(this.branchId, this.s, this.x, steer);
      const target = adjacentAfter?.switchTarget ?? null;
      if (target) {
        const oldYaw = this.frame.yaw;
        this.branchId = target.branchId;
        this.s = target.s;
        this.x = target.lateralX;
        this.graph.sample(this.branchId, this.s, this.frame);
        this.heading = clamp(
          this.heading + wrapAngle(this.frame.yaw - oldYaw),
          -MAX_HEADING,
          MAX_HEADING,
        );
        this.branchCooldown = target.isMergeToMain ? 0.35 : 0.1;
        this.emit(target.isMergeToMain ? 'merge' : 'branch');
      } else if (this.branchId === 'main') {
        const entry = this.graph.resolveBranchEntry(this.s, this.x, {
          leadMeters: BRANCH_ENTRY_LEAD,
          trailMeters: BRANCH_ENTRY_TRAIL,
          threshold: BRANCH_ENTRY_THRESHOLD,
          steer,
        });
        if (entry) {
          const oldYaw = this.frame.yaw;
          this.branchId = entry.branchId;
          this.s = entry.s;
          this.x = entry.lateralX;
          this.graph.sample(this.branchId, this.s, this.frame);
          this.heading = clamp(
            this.heading + wrapAngle(this.frame.yaw - oldYaw),
            -MAX_HEADING,
            MAX_HEADING,
          );
          this.branchCooldown = 0.14;
          this.emit('branch');
        }
      }
    }

    // Advance along main or active Y-branch (auto-merging seamlessly back onto main at mergeS)
    const preStepYaw = this.frame.yaw;
    const stepped = this.graph.stepBranch(this.branchId, this.s, ds, this.x);
    this.branchId = stepped.branchId;
    this.s = stepped.s;
    this.x = stepped.lateralX;
    if (stepped.merged) {
      this.graph.sample(this.branchId, this.s, this.frame);
      this.heading = clamp(
        this.heading + wrapAngle(this.frame.yaw - preStepYaw),
        -MAX_HEADING,
        MAX_HEADING,
      );
      this.branchCooldown = 1.0;
      this.emit('merge');
    }

    if (ds > 0) {
      this.distanceTraveled += ds;
      const onExitSpur =
        this.branchId !== 'main' && Boolean(this.graph.getBranch(this.branchId)?.exitOnly);
      if (this.graph.isMainClosed() && !onExitSpur) {
        this.laps = Math.floor(this.distanceTraveled / this.graph.mainLength);
      }
    }

    this.graph.sample(this.branchId, this.s, this.frame);
    const nextHalfWidth = this.frame.width * 0.5;
    this.syncWorldPos();

    // Windowed local projection guarantees vertically stacked overpasses never snap to the wrong deck
    let deckY = this.frame.pos[1];
    if (!this.grounded) {
      const proj = this.graph.projectNear(
        this.branchId,
        this.s,
        this.worldPos[0],
        this.y,
        this.worldPos[2],
        35,
      );
      deckY = proj.frame.pos[1];
    }
    this.groundY = deckY;

    // Authored ramp jump impulses (every ramp has a visible spring pad — zero phantom launches!)
    this.checkRamps(nextHalfWidth);

    // Crisp arcade vertical physics (GRAVITY = 19 m/s^2):
    // Keep grounded bikes smoothly planted on slopes/crests — NEVER derive launch vy from
    // noisy (deckY - lastGroundY) / dt spikes; only deliberate ramps/springs/launch pads or
    // genuine cliff drop-offs (> 1.35m) detach the rider into the air.
    if (this.grounded) {
      const overCoastalCliffLip =
        onOceanCliffSide &&
        !crossingTowardAdjacent &&
        Math.abs(this.x) > nextHalfWidth + SHOULDER_WIDTH + 0.55;
      const drop = this.y - deckY;
      if (overCoastalCliffLip) {
        this.grounded = false;
        this.vy = Math.min(this.vy, -1.8);
      } else if (drop > 1.35) {
        this.grounded = false;
        this.vy = clamp(this.v * Math.sin(this.frame.pitch), -5, 1.5);
      } else {
        this.y = deckY;
        this.vy = clamp(this.v * Math.sin(this.frame.pitch), -6, 6);
      }
    }

    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;

      const overOceanBeyondShoulder =
        onOceanCliffSide && Math.abs(this.x) > nextHalfWidth + SHOULDER_WIDTH + 0.55;
      const withinLandingDeck =
        !overOceanBeyondShoulder && Math.abs(this.x) <= nextHalfWidth + SHOULDER_WIDTH + 1.5;
      if (withinLandingDeck && this.y <= deckY && this.vy <= 0.5) {
        const impactSpeed = -this.vy;
        this.squash = clamp(impactSpeed / 14, 0.15, 0.9);
        this.suspensionVel = clamp(-impactSpeed * 0.36, -3.4, -0.75);
        this.leanVel += wobble(this.clock * 7) * this.squash * 2.4;
        this.y = deckY;
        this.vy = 0;
        this.grounded = true;
        this.emit('land');
      } else if (
        (overOceanBeyondShoulder && this.y <= 0.25) ||
        this.y < deckY - RESCUE_DROP_LIMIT ||
        this.y < RESCUE_WATER_Y
      ) {
        const hitSea = this.y <= 0.5;
        this.startRescue(hitSea);
        return;
      }
    }

    this.forkHint =
      this.branchId === 'main'
        ? this.graph.findForkWindow(this.s, FORK_HINT_LEAD, FORK_HINT_TRAIL)
        : null;
    this.syncWorldPos();
  }

  /**
   * Finish-line celebratory roll-to-stop: coasts forward a bounded distance (~20–34 m)
   * with smooth progressive braking until the bike parks completely stationary (`v === 0`).
   */
  coastToStop(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    if (safeDt <= 0) return;

    this.clock += safeDt;
    this.dashing = false;
    this.turbo = false;
    this.surge = Math.max(0, this.surge - safeDt * 2.5);
    this.fever = Math.max(0, this.fever - safeDt * 2.5);
    this.blast = Math.max(0, this.blast - safeDt * 3.0);
    this.squash *= Math.exp(-safeDt * 7);
    this.lean *= Math.exp(-safeDt * 6);
    this.leanVel *= Math.exp(-safeDt * 8);
    this.forkHint = null;

    // Progressive braking: linear brake + viscous drag guarantees exact halt within ~1.6–2.4 s
    if (this.v > 0) {
      const decel = 9.5 + this.v * 0.72;
      this.v = Math.max(0, this.v - decel * safeDt);
      if (this.v < 0.08) this.v = 0;
    }

    if (this.v > 0) {
      const ds = this.v * safeDt;
      // Gently drift back toward road centerline while rolling to a halt
      this.x *= Math.exp(-safeDt * 1.4);
      const stepped = this.graph.stepBranch(this.branchId, this.s, ds, this.x);
      this.branchId = stepped.branchId;
      this.s = stepped.s;
      this.x = stepped.lateralX;
      this.distanceTraveled += ds;
      this.spin += ds;
      this.graph.sample(this.branchId, this.s, this.frame);
    }

    // Settle any remaining airtime smoothly onto the finish deck
    const deckY = this.frame.pos[1];
    this.groundY = deckY;
    if (!this.grounded) {
      this.vy -= GRAVITY * safeDt;
      this.y += this.vy * safeDt;
      if (this.y <= deckY) {
        this.y = deckY;
        this.vy = 0;
        this.grounded = true;
      }
    } else {
      this.y = deckY;
      this.vy = 0;
    }

    this.syncWorldPos();
  }
}

export const RIDER_SPEED = {
  cruise: CRUISE_SPEED,
  dash: DASH_SPEED,
  fever: FEVER_SPEED,
  turbo: TURBO_SPEED,
  overdrive: OVERDRIVE_SPEED,
  surge: SURGE_SPEED,
  blast: BLAST_SPEED,
  boost: DASH_SPEED,
} as const;

export const RIDER_EFFECT_SECONDS = {
  blast: BLAST_SECONDS,
  fever: FEVER_SECONDS,
  magnet: MAGNET_SECONDS,
  surge: SURGE_SECONDS,
} as const;
