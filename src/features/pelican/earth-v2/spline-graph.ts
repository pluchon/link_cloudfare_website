import type {
  BranchSide,
  BranchSpline,
  GlideFeature,
  Overpass,
  RoadSurface,
  RouteSplinesData,
  RouteZone,
  SplineSample,
  Waterway,
  ZoneSlug,
} from './spline-schema';

export interface SplineFrame {
  branchId: string;
  s: number;
  pos: [number, number, number];
  tan: [number, number, number];
  up: [number, number, number];
  right: [number, number, number];
  width: number;
  /** Three.js Y-up CCW rotation.y aligning local -Z forward onto horizontal tangent. */
  yaw: number;
  /** Slope pitch angle in radians (positive = uphill). */
  pitch: number;
  /** Signed horizontal curvature dYaw/ds in rad/m (+curve = left/CCW turn, -curve = right/CW turn). */
  curve: number;
  zone: ZoneSlug;
  surface: RoadSurface;
}

export interface ForkWindow {
  readonly branchId: string;
  readonly side: BranchSide;
  readonly forkS: number;
  readonly mergeS: number;
  /** Signed arc-length offset from forkS to s along main (negative before fork, positive past fork). */
  readonly offsetFromFork: number;
  /** Remaining distance until forkS (positive before fork, <= 0 once reached). */
  readonly distanceToFork: number;
}

export interface BranchEntryOptions {
  readonly leadMeters?: number;
  readonly trailMeters?: number;
  readonly threshold?: number;
  /** Optional steering input in [-1, 1] (-1 left, +1 right) to reject accidental opposite-steer latches. */
  readonly steer?: number;
}

export interface BranchEntryResult {
  readonly branchId: string;
  readonly side: BranchSide;
  readonly s: number;
  readonly lateralX: number;
  readonly forkS: number;
  readonly mergeS: number;
}

export interface BranchExitResult {
  readonly branchId: 'main';
  readonly s: number;
  readonly lateralX: number;
}

export interface AdjacentDeckInfo {
  /** Which side of the current track the adjacent deck lies on (-1 = left, +1 = right). */
  readonly side: -1 | 1;
  /** Physical edge-to-edge gap between decks in meters (<= 0 means decks physically overlap). */
  readonly edgeGap: number;
  /** True when inside the 35m paved fork/merge apron where cross-cutting is unrestricted. */
  readonly inForkApron?: boolean;
  /** Non-null when the rider's 3D position has physically crossed onto the adjacent deck. */
  readonly switchTarget: {
    readonly branchId: string;
    readonly s: number;
    readonly lateralX: number;
    readonly isMergeToMain: boolean;
  } | null;
}

export interface BranchStepResult {
  readonly branchId: string;
  readonly s: number;
  readonly lateralX: number;
  readonly merged: boolean;
  readonly overflowS: number;
}

export interface ClimateBlend {
  readonly primarySlug: ZoneSlug;
  readonly secondarySlug: ZoneSlug;
  /** Weight of secondarySlug in [0, 0.5]; 0 means 100% primarySlug, 0.5 means exact boundary midpoint. */
  readonly weight: number;
}

export interface SplineProjection {
  readonly branchId: string;
  readonly s: number;
  readonly lateralX: number;
  readonly verticalY: number;
  readonly distance: number;
  readonly frame: SplineFrame;
}

export interface SpawnPoint {
  readonly slug: ZoneSlug;
  readonly name: string;
  readonly zoneIndex: number;
  readonly branchId: 'main';
  readonly s: number;
  readonly frame: SplineFrame;
}

interface TrackRecord {
  readonly id: string;
  readonly closed: boolean;
  readonly totalLength: number;
  readonly samples: readonly SplineSample[];
}

const DEFAULT_FORK_LEAD_METERS = 20;
const DEFAULT_FORK_TRAIL_METERS = 12;
const DEFAULT_ENTRY_THRESHOLD_METERS = 0.5;
const DEFAULT_PROJECT_WINDOW_RADIUS = 40;
const EPS = 1e-6;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function smoothstep(u: number): number {
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Three.js Y-up CCW rotation.y mapping local -Z forward `(0, 0, -1)` onto horizontal
 * tangent `(-sin(yaw), 0, -cos(yaw))`: tan=(1,0,0) -> -PI/2, tan=(-1,0,0) -> +PI/2.
 */
function yawFromTangent(tx: number, tz: number): number {
  return Math.atan2(-tx, -tz);
}

function createEmptyFrame(branchId: string, zone: ZoneSlug, surface: RoadSurface): SplineFrame {
  return {
    branchId,
    s: 0,
    pos: [0, 0, 0],
    tan: [0, 0, -1],
    up: [0, 1, 0],
    right: [1, 0, 0],
    width: 8,
    yaw: 0,
    pitch: 0,
    curve: 0,
    zone,
    surface,
  };
}

function findSegmentIndex(samples: readonly SplineSample[], s: number): number {
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    const midSample = samples[mid];
    if (midSample && midSample.s <= s) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function orthonormalizeFrame(
  tx: number,
  ty: number,
  tz: number,
  ux: number,
  uy: number,
  uz: number,
  outTan: [number, number, number],
  outUp: [number, number, number],
  outRight: [number, number, number],
): void {
  const tLen = Math.hypot(tx, ty, tz);
  const ntx = tLen > EPS ? tx / tLen : 0;
  const nty = tLen > EPS ? ty / tLen : 0;
  const ntz = tLen > EPS ? tz / tLen : -1;

  // Right-handed Three.js Y-up: right = normalize(tan x up)
  let rx = nty * uz - ntz * uy;
  let ry = ntz * ux - ntx * uz;
  let rz = ntx * uy - nty * ux;
  let rLen = Math.hypot(rx, ry, rz);

  if (rLen <= EPS) {
    // Fallback cross against world +Y, then +X if tangent is vertical
    rx = -ntz;
    ry = 0;
    rz = ntx;
    rLen = Math.hypot(rx, ry, rz);
    if (rLen <= EPS) {
      rx = 0;
      ry = ntz;
      rz = -nty;
      rLen = Math.hypot(rx, ry, rz);
    }
  }

  const nrx = rLen > EPS ? rx / rLen : 1;
  const nry = rLen > EPS ? ry / rLen : 0;
  const nrz = rLen > EPS ? rz / rLen : 0;

  // Re-orthogonalize up = normalize(right x tan)
  const oux = nry * ntz - nrz * nty;
  const ouy = nrz * ntx - nrx * ntz;
  const ouz = nrx * nty - nry * ntx;
  const ouLen = Math.hypot(oux, ouy, ouz);

  outTan[0] = ntx;
  outTan[1] = nty;
  outTan[2] = ntz;

  outRight[0] = nrx;
  outRight[1] = nry;
  outRight[2] = nrz;

  outUp[0] = ouLen > EPS ? oux / ouLen : 0;
  outUp[1] = ouLen > EPS ? ouy / ouLen : 1;
  outUp[2] = ouLen > EPS ? ouz / ouLen : 0;
}

/** Curated wide, sunlit/sunset open-vista main-road starting zones on Island 1 (no tunnels, broken bridges, or fork mouths). */
export const CURATED_ISLAND1_START_ZONES: readonly ZoneSlug[] = [
  'beach',
  'flower',
  'sakura',
  'balloon',
  'autumn',
  'palm',
];

export class SplineGraph {
  readonly data: RouteSplinesData;
  readonly mainLength: number;
  readonly isClosed: boolean;

  private readonly tracks: ReadonlyMap<string, TrackRecord>;
  private readonly branchMap: ReadonlyMap<string, BranchSpline>;
  private readonly zoneBySlug: ReadonlyMap<ZoneSlug, RouteZone>;

  constructor(data: RouteSplinesData) {
    this.data = data;
    this.mainLength = data.mainLoop.totalLength;
    this.isClosed = data.mainLoop.closed;

    const tracks = new Map<string, TrackRecord>();
    tracks.set('main', {
      id: 'main',
      closed: data.mainLoop.closed,
      totalLength: data.mainLoop.totalLength,
      samples: data.mainLoop.samples,
    });

    const branchMap = new Map<string, BranchSpline>();
    for (const branch of data.branches) {
      branchMap.set(branch.id, branch);
      tracks.set(branch.id, {
        id: branch.id,
        closed: false,
        totalLength: branch.totalLength,
        samples: branch.samples,
      });
    }

    const zoneBySlug = new Map<ZoneSlug, RouteZone>();
    for (const zone of data.zones) {
      zoneBySlug.set(zone.slug, zone);
    }

    this.tracks = tracks;
    this.branchMap = branchMap;
    this.zoneBySlug = zoneBySlug;
  }

  /** Seamlessly wrap any arc-length s onto the closed main loop in [0, mainLength) (or clamp when open). */
  wrapS(s: number): number {
    const len = this.mainLength;
    if (!this.isClosed) {
      return clamp(s, 0, len);
    }
    const wrapped = ((s % len) + len) % len;
    if (wrapped >= len || wrapped === 0) return 0;
    return wrapped;
  }

  /** Shortest signed distance from fromS to toS along the main track. */
  signedDeltaMain(fromS: number, toS: number): number {
    if (!this.isClosed) {
      return clamp(toS, 0, this.mainLength) - clamp(fromS, 0, this.mainLength);
    }
    const half = this.mainLength * 0.5;
    let delta = this.wrapS(toS - fromS);
    if (delta > half) delta -= this.mainLength;
    return delta;
  }

  getZones(): readonly RouteZone[] {
    return this.data.zones;
  }

  findZoneBySlug(slug: ZoneSlug): RouteZone | undefined {
    return this.zoneBySlug.get(slug);
  }

  getZoneBySlug(slug: ZoneSlug): RouteZone {
    const zone = this.zoneBySlug.get(slug);
    if (!zone) {
      throw new Error(`Unknown zone slug "${slug}"`);
    }
    return zone;
  }

  getZoneAt(s: number): RouteZone {
    const wrapped = this.wrapS(s);
    const zones = this.data.zones;
    let lo = 0;
    let hi = zones.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      const midZone = zones[mid];
      if (midZone && wrapped >= midZone.startS) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    const found = zones[lo];
    if (!found) {
      throw new Error('RouteSplinesData contains no zones');
    }
    return found;
  }

  zoneAt(s: number): ZoneSlug {
    return this.getZoneAt(s).slug;
  }

  getBranches(): readonly BranchSpline[] {
    return this.data.branches;
  }

  isMainClosed(): boolean {
    return this.data.mainLoop.closed;
  }

  getBranch(branchId: string): BranchSpline | undefined {
    return this.branchMap.get(branchId);
  }

  getGlideFeatures(branchId?: string): readonly GlideFeature[] {
    if (branchId === undefined) return this.data.glideFeatures;
    return this.data.glideFeatures.filter((feature) => feature.branchId === branchId);
  }

  getOverpasses(): readonly Overpass[] {
    return this.data.overpasses;
  }

  getWaterways(): readonly Waterway[] {
    return this.data.waterways;
  }

  private requireTrack(branchId: string): TrackRecord {
    const track = this.tracks.get(branchId);
    if (!track) {
      throw new Error(`Unknown spline branch "${branchId}"`);
    }
    return track;
  }

  /**
   * Sample position, orthonormal tangent/up/right basis, road width, yaw, pitch,
   * horizontal curvature, zone, and surface at arc-length s on branchId.
   * Reuses `out` in-place when supplied to avoid per-frame allocations.
   */
  sample(branchId: string, s: number, out?: SplineFrame): SplineFrame {
    const track = this.requireTrack(branchId);
    const samples = track.samples;
    const first = samples[0];
    const last = samples[samples.length - 1];
    if (!first || !last) {
      throw new Error(`Spline branch "${branchId}" has no samples`);
    }

    const clampedS = track.closed ? this.wrapS(s) : clamp(s, 0, track.totalLength);

    let a: SplineSample = first;
    let b: SplineSample = last;
    let segLen = 0;
    let t = 0;

    if (track.closed && clampedS >= last.s && last.s < track.totalLength - EPS) {
      // Closing segment wrapping from last sample back to first sample
      a = last;
      b = first;
      segLen = track.totalLength - last.s;
      t = segLen > EPS ? clamp((clampedS - last.s) / segLen, 0, 1) : 0;
    } else if (clampedS <= first.s) {
      a = first;
      b = samples[1] ?? first;
      segLen = Math.max(0, b.s - a.s);
      t = 0;
    } else if (clampedS >= last.s) {
      a = samples[samples.length - 2] ?? last;
      b = last;
      segLen = Math.max(0, b.s - a.s);
      t = 1;
    } else {
      const idx = findSegmentIndex(samples, clampedS);
      a = samples[idx] ?? first;
      b = samples[idx + 1] ?? last;
      segLen = Math.max(0, b.s - a.s);
      t = segLen > EPS ? clamp((clampedS - a.s) / segLen, 0, 1) : 0;
    }

    const nearest = t < 0.5 ? a : b;
    const target = out ?? createEmptyFrame(branchId, nearest.zone, nearest.surface);

    target.branchId = branchId;
    target.s = clampedS;

    target.pos[0] = a.pos[0] + (b.pos[0] - a.pos[0]) * t;
    target.pos[1] = a.pos[1] + (b.pos[1] - a.pos[1]) * t;
    target.pos[2] = a.pos[2] + (b.pos[2] - a.pos[2]) * t;

    const tx = a.tan[0] + (b.tan[0] - a.tan[0]) * t;
    const ty = a.tan[1] + (b.tan[1] - a.tan[1]) * t;
    const tz = a.tan[2] + (b.tan[2] - a.tan[2]) * t;

    const ux = a.up[0] + (b.up[0] - a.up[0]) * t;
    const uy = a.up[1] + (b.up[1] - a.up[1]) * t;
    const uz = a.up[2] + (b.up[2] - a.up[2]) * t;

    orthonormalizeFrame(tx, ty, tz, ux, uy, uz, target.tan, target.up, target.right);

    target.width = a.width + (b.width - a.width) * t;
    target.yaw = yawFromTangent(target.tan[0], target.tan[2]);
    target.pitch = Math.atan2(target.tan[1], Math.hypot(target.tan[0], target.tan[2]));

    if (segLen > EPS) {
      const yawA = yawFromTangent(a.tan[0], a.tan[2]);
      const yawB = yawFromTangent(b.tan[0], b.tan[2]);
      target.curve = wrapAngle(yawB - yawA) / segLen;
    } else {
      target.curve = 0;
    }

    target.zone = track.closed ? this.getZoneAt(clampedS).slug : nearest.zone;
    target.surface = nearest.surface;

    return target;
  }

  /**
   * Locate the closest Y-branch fork window covering `s` on the main loop.
   * Returns null when not approaching or passing any branch fork.
   */
  findForkWindow(
    s: number,
    leadMeters = DEFAULT_FORK_LEAD_METERS,
    trailMeters = DEFAULT_FORK_TRAIL_METERS,
  ): ForkWindow | null {
    const wrappedS = this.wrapS(s);
    let best: ForkWindow | null = null;
    let bestAbsOffset = Infinity;

    for (const branch of this.data.branches) {
      if (branch.parent !== 'main') continue;
      const offsetFromFork = this.signedDeltaMain(branch.forkS, wrappedS);
      if (offsetFromFork >= -leadMeters && offsetFromFork <= trailMeters) {
        const absOffset = Math.abs(offsetFromFork);
        if (absOffset < bestAbsOffset) {
          bestAbsOffset = absOffset;
          best = {
            branchId: branch.id,
            side: branch.side,
            forkS: branch.forkS,
            mergeS: branch.mergeS,
            offsetFromFork,
            distanceToFork: -offsetFromFork,
          };
        }
      }
    }

    return best;
  }

  /**
   * Resolve steering into a Y-branch from `main` based on lateral offset (`lateralX < 0` left,
   * `lateralX > 0` right). Computes initial branch arc-length and continuous lateral offset.
   */
  resolveBranchEntry(
    s: number,
    lateralX: number,
    options?: BranchEntryOptions,
  ): BranchEntryResult | null {
    const leadMeters = options?.leadMeters ?? DEFAULT_FORK_LEAD_METERS;
    const trailMeters = options?.trailMeters ?? DEFAULT_FORK_TRAIL_METERS;
    const threshold = options?.threshold ?? DEFAULT_ENTRY_THRESHOLD_METERS;
    const steer = options?.steer ?? 0;

    const wrappedS = this.wrapS(s);
    let chosen: BranchSpline | null = null;
    let chosenOffset = 0;
    let bestAbsOffset = Infinity;

    for (const branch of this.data.branches) {
      if (branch.parent !== 'main') continue;
      const offsetFromFork = this.signedDeltaMain(branch.forkS, wrappedS);
      if (offsetFromFork < -leadMeters || offsetFromFork > trailMeters) {
        continue;
      }
      const sideSign = branch.side === 'right' ? 1 : -1;
      if (branch.exitOnly) {
        // Exit-only cross-sea bridge spur: require deliberate right-lane commitment & active steer
        // so straight cruising on main NEVER accidentally pulls the rider onto the bridge!
        const mainHalf = this.sample('main', wrappedS).width * 0.5;
        const exitThreshold = Math.max(2.8, mainHalf * 0.52);
        if (sideSign * lateralX < exitThreshold || sideSign * steer < 0.15) {
          continue;
        }
      } else {
        const steeredIntoSide = sideSign * lateralX >= threshold;
        if (!steeredIntoSide) {
          continue;
        }
        // If the rider is actively steering away from the branch at the early fork mouth,
        // do not hijack them onto the branch unless they are already far over on the branch deck.
        if (
          offsetFromFork <= 8 &&
          sideSign * steer < -0.25 &&
          sideSign * lateralX < threshold + 1.5
        ) {
          continue;
        }
      }
      const absOffset = Math.abs(offsetFromFork);
      if (absOffset < bestAbsOffset) {
        bestAbsOffset = absOffset;
        chosen = branch;
        chosenOffset = offsetFromFork;
      }
    }

    if (!chosen) return null;

    const mainFrame = this.sample('main', wrappedS);
    const worldX = mainFrame.pos[0] + mainFrame.right[0] * lateralX;
    const worldY = mainFrame.pos[1] + mainFrame.right[1] * lateralX;
    const worldZ = mainFrame.pos[2] + mainFrame.right[2] * lateralX;

    const hintBranchS = clamp(chosenOffset, 0, chosen.totalLength);
    const projected = this.projectNear(
      chosen.id,
      hintBranchS,
      worldX,
      worldY,
      worldZ,
      Math.max(leadMeters, trailMeters) + 12,
    );

    // Once the two decks have physically begun separating past forkS, require the bike's
    // 3D position to actually sit closer to the branch deck than main so a rider hugging
    // the edge of the main road never gets pulled onto a diverged branch.
    if (chosenOffset > 3.5) {
      const distToMain = Math.abs(lateralX);
      const distToBranch = Math.abs(projected.lateralX);
      const branchHalfWidth = projected.frame.width * 0.5;
      if (
        Math.abs(projected.verticalY) > 4.5 ||
        distToBranch > branchHalfWidth + 1.8 ||
        distToBranch > distToMain + 0.35
      ) {
        return null;
      }
    }

    return {
      branchId: chosen.id,
      side: chosen.side,
      s: projected.s,
      lateralX: projected.lateralX,
      forkS: chosen.forkS,
      mergeS: chosen.mergeS,
    };
  }

  /**
   * Symmetric recovery while still inside a fork's early split overlap window: if the rider
   * drifted onto a branch near `forkS` and immediately steered physically back onto the `main`
   * deck, seamlessly transfer tracking back to `main` with continuous 3D lateral projection.
   */
  resolveBranchExitToMain(branchId: string, s: number, lateralX: number): BranchExitResult | null {
    if (branchId === 'main') return null;
    const branch = this.branchMap.get(branchId);
    if (!branch) return null;

    const recoveryWindow = Math.min(64, branch.totalLength * 0.42);
    if (s < 0 || s > recoveryWindow) return null;

    const branchFrame = this.sample(branchId, s);
    const worldX = branchFrame.pos[0] + branchFrame.right[0] * lateralX;
    const worldY = branchFrame.pos[1] + branchFrame.right[1] * lateralX;
    const worldZ = branchFrame.pos[2] + branchFrame.right[2] * lateralX;

    const hintMainS = this.wrapS(branch.forkS + s);
    const mainProj = this.projectNear('main', hintMainS, worldX, worldY, worldZ, 52);
    if (Math.abs(mainProj.verticalY) > 4.5) return null;

    const mainHalfWidth = mainProj.frame.width * 0.5;
    const distToMain = Math.abs(mainProj.lateralX);
    const distToBranch = Math.abs(lateralX);
    const crossedBackTowardMain =
      (branch.side === 'right' && lateralX <= -0.35) ||
      (branch.side === 'left' && lateralX >= 0.35);

    const physicallyOnMainDeck =
      distToMain <= mainHalfWidth + 1.35 &&
      (distToMain + 0.35 < distToBranch ||
        (crossedBackTowardMain && distToMain <= mainHalfWidth + 1.0));

    if (!physicallyOnMainDeck) return null;

    return {
      branchId: 'main',
      s: mainProj.s,
      lateralX: mainProj.lateralX,
    };
  }

  /**
   * True when `mainS` falls anywhere inside an active Y-branch `[forkS - margin, mergeS + margin]`
   * span on the closed main loop (properly handling circular wrap-around).
   */
  isInsideAnyBranchSpan(mainS: number, marginMeters = 40): boolean {
    const wrappedS = this.wrapS(mainS);
    for (const br of this.data.branches) {
      if (br.parent !== 'main') continue;
      const spanMain = this.wrapS(br.mergeS - br.forkS);
      const sinceFork = this.signedDeltaMain(br.forkS, wrappedS);
      if (sinceFork >= -marginMeters && sinceFork <= spanMain + marginMeters) {
        return true;
      }
    }
    return false;
  }

  /**
   * True when a 3D world point falls within `halfWidth + extraClearance` horizontally and
   * 5m vertically of ANY road centerline (`main` or any Y-branch). Used to keep roadside
   * poles, bunting arches, and props strictly clear of adjacent fork decks and tight bends.
   */
  isPointNearAnyRoad(
    worldX: number,
    worldY: number,
    worldZ: number,
    extraClearance = 2.0,
    hintMainS?: number,
  ): boolean {
    const mainProj = this.projectNear(
      'main',
      hintMainS ?? 0,
      worldX,
      worldY,
      worldZ,
      hintMainS !== undefined ? 140 : this.mainLength * 0.25,
    );
    if (
      Math.abs(mainProj.verticalY) <= 5.0 &&
      Math.abs(mainProj.lateralX) <= mainProj.frame.width * 0.5 + extraClearance
    ) {
      return true;
    }

    for (const br of this.data.branches) {
      const brProj = this.projectNear(
        br.id,
        br.totalLength * 0.5,
        worldX,
        worldY,
        worldZ,
        br.totalLength,
      );
      if (
        Math.abs(brProj.verticalY) <= 5.0 &&
        Math.abs(brProj.lateralX) <= brProj.frame.width * 0.5 + extraClearance
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Unified 3D physical adjacent-deck detector for fork aprons and parallel/nested branches.
   * Unlike fixed `trailMeters` cutoffs, this uses actual 3D centerline separation so players
   * can smoothly change their mind at ANY point while two road decks remain physically
   * reachable, without shoulder forces fighting them or locking them into the wrong branch.
   */
  findAdjacentDeck(
    branchId: string,
    s: number,
    lateralX: number,
    steer = 0,
  ): AdjacentDeckInfo | null {
    const currFrame = this.sample(branchId, s);
    const currHalf = currFrame.width * 0.5;
    const distToCurr = Math.abs(lateralX);

    const worldX = currFrame.pos[0] + currFrame.right[0] * lateralX;
    const worldY = currFrame.pos[1] + currFrame.right[1] * lateralX;
    const worldZ = currFrame.pos[2] + currFrame.right[2] * lateralX;

    const candidates: Array<{
      readonly id: string;
      readonly hintS: number;
      readonly fallbackSide: -1 | 1;
      readonly totalLength: number;
    }> = [];

    if (branchId === 'main') {
      const wrappedS = this.wrapS(s);
      for (const br of this.data.branches) {
        if (br.parent !== 'main') continue;
        const spanMain = this.wrapS(br.mergeS - br.forkS);
        const sinceFork = this.signedDeltaMain(br.forkS, wrappedS);
        if (sinceFork >= -16 && sinceFork <= spanMain + 16) {
          const hintS = clamp(
            (sinceFork / Math.max(1, spanMain)) * br.totalLength,
            0,
            br.totalLength,
          );
          candidates.push({
            id: br.id,
            hintS,
            fallbackSide: br.side === 'right' ? 1 : -1,
            totalLength: br.totalLength,
          });
        }
      }
    } else {
      const currBr = this.branchMap.get(branchId);
      if (!currBr) return null;
      const parentTrack = this.tracks.get(currBr.parent);
      if (!parentTrack) return null;

      // 1. Direct parent track ('main' or parent Y-branch)
      const currSpanParent = parentTrack.closed
        ? this.wrapS(currBr.mergeS - currBr.forkS)
        : Math.max(1, currBr.mergeS - currBr.forkS);
      const rawHintParentS = currBr.forkS + (s / Math.max(1, currBr.totalLength)) * currSpanParent;
      const hintParentS = parentTrack.closed
        ? this.wrapS(rawHintParentS)
        : clamp(rawHintParentS, 0, parentTrack.totalLength);
      candidates.push({
        id: currBr.parent,
        hintS: hintParentS,
        fallbackSide: currBr.side === 'right' ? -1 : 1,
        totalLength: parentTrack.totalLength,
      });

      // 2. Direct child sub-branches forking off THIS branch ("岔中岔")
      for (const child of this.data.branches) {
        if (child.parent !== branchId) continue;
        const childSpan = Math.max(1, child.mergeS - child.forkS);
        const sinceChildFork = s - child.forkS;
        if (sinceChildFork >= -16 && sinceChildFork <= childSpan + 16) {
          const hintChildS = clamp(
            (sinceChildFork / childSpan) * child.totalLength,
            0,
            child.totalLength,
          );
          candidates.push({
            id: child.id,
            hintS: hintChildS,
            fallbackSide: child.side === 'right' ? 1 : -1,
            totalLength: child.totalLength,
          });
        }
      }

      // 3. Sibling overlapping branches sharing the same parent
      for (const other of this.data.branches) {
        if (other.id === branchId || other.parent !== currBr.parent) continue;
        const otherSpan = parentTrack.closed
          ? this.wrapS(other.mergeS - other.forkS)
          : Math.max(1, other.mergeS - other.forkS);
        const sinceOtherFork = parentTrack.closed
          ? this.signedDeltaMain(other.forkS, hintParentS)
          : hintParentS - other.forkS;
        if (sinceOtherFork >= -16 && sinceOtherFork <= otherSpan + 16) {
          const hintOtherS = clamp(
            (sinceOtherFork / Math.max(1, otherSpan)) * other.totalLength,
            0,
            other.totalLength,
          );
          candidates.push({
            id: other.id,
            hintS: hintOtherS,
            fallbackSide: other.side === 'right' ? 1 : -1,
            totalLength: other.totalLength,
          });
        }
      }
    }

    let best: AdjacentDeckInfo | null = null;
    for (const cand of candidates) {
      const proj = this.projectNear(cand.id, cand.hintS, worldX, worldY, worldZ, 68);
      if (Math.abs(proj.verticalY) > 4.2) continue;

      const tanDot =
        currFrame.tan[0] * proj.frame.tan[0] +
        currFrame.tan[1] * proj.frame.tan[1] +
        currFrame.tan[2] * proj.frame.tan[2];
      if (tanDot < 0.35) continue;

      const sepX = proj.frame.pos[0] - currFrame.pos[0];
      const sepY = proj.frame.pos[1] - currFrame.pos[1];
      const sepZ = proj.frame.pos[2] - currFrame.pos[2];
      const signedSep =
        sepX * currFrame.right[0] + sepY * currFrame.right[1] + sepZ * currFrame.right[2];
      const centerSep = Math.abs(signedSep);
      const side: -1 | 1 = centerSep >= 0.25 ? (signedSep > 0 ? 1 : -1) : cand.fallbackSide;

      const candHalf = proj.frame.width * 0.5;
      const edgeGap = centerSep - currHalf - candHalf;
      const distToCand = Math.abs(proj.lateralX);

      const candBr = cand.id !== 'main' ? this.branchMap.get(cand.id) : undefined;
      const currBrForApron = branchId !== 'main' ? this.branchMap.get(branchId) : undefined;
      const candNearFork = proj.s >= 0 && proj.s <= 38;
      const candNearMerge = !candBr?.exitOnly && proj.s >= cand.totalLength - 28;
      const currNearFork = s >= 0 && s <= 38;
      const currNearMerge =
        currBrForApron !== undefined &&
        !currBrForApron.exitOnly &&
        s >= currBrForApron.totalLength - 28;
      const inForkApron =
        Math.abs(proj.verticalY) <= 1.5 &&
        ((cand.id !== 'main' && (candNearFork || candNearMerge)) ||
          (currBrForApron !== undefined &&
            cand.id === currBrForApron.parent &&
            (currNearFork || currNearMerge)));
      const maxTraversableGap = inForkApron ? 14.5 : 4.8;

      // Skip decks that have already diverged into separate valleys beyond traversable verge/apron
      if (edgeGap > maxTraversableGap && distToCand > candHalf + 2.0) continue;

      // Avoid jumping from main onto the very tail of a branch that is about to merge back
      const enteringBranchTail =
        cand.id !== 'main' &&
        (proj.s < 0.5 || (!candBr?.exitOnly && proj.s > cand.totalLength - 18));
      const exitingBranchStart = cand.id === 'main' && s < 0.3;

      let switchTarget: AdjacentDeckInfo['switchTarget'] = null;
      const switchReach = inForkApron ? candHalf + 2.6 : candHalf + 1.6;
      const leavingMainForExitSpur = branchId === 'main' && Boolean(candBr?.exitOnly);
      if (!enteringBranchTail && !exitingBranchStart && distToCand <= switchReach) {
        if (leavingMainForExitSpur) {
          // Cross-sea bridge fork: never hijack a rider cruising straight on `main`!
          // Require clear right-side lane commitment AND either active right steer or physically
          // crossing beyond the main road's right lane onto the bridge deck.
          const exitLaneGate = Math.max(2.6, currHalf * 0.5);
          const activelyChoosingBridge = side * lateralX >= exitLaneGate && side * steer > 0.15;
          const physicallyPastMainEdge =
            side * lateralX >= Math.max(3.6, currHalf * 0.74) &&
            distToCand + 0.65 < distToCurr &&
            side * steer >= -0.1;
          if (activelyChoosingBridge || physicallyPastMainEdge) {
            switchTarget = {
              branchId: cand.id,
              s: proj.s,
              lateralX: proj.lateralX,
              isMergeToMain: false,
            };
          }
        } else if (centerSep < 0.45) {
          // Right at the mouth where centerlines coincide: require deliberate side lean & non-opposing steer
          if (side * lateralX >= 1.35 && side * steer >= -0.2) {
            switchTarget = {
              branchId: cand.id,
              s: proj.s,
              lateralX: proj.lateralX,
              isMergeToMain: cand.id === 'main',
            };
          }
        } else {
          const closerToCand =
            distToCand + 0.16 < distToCurr &&
            (branchId !== 'main' ||
              centerSep >= 2.2 ||
              side * lateralX >= Math.max(1.8, currHalf * 0.36) ||
              side * steer > 0.15);
          const steeringAcrossMidpoint =
            side * steer > 0.2 && distToCand <= distToCurr + 0.3 && side * lateralX >= 1.05;
          if (closerToCand || steeringAcrossMidpoint) {
            switchTarget = {
              branchId: cand.id,
              s: proj.s,
              lateralX: proj.lateralX,
              isMergeToMain: cand.id === 'main',
            };
          }
        }
      }

      if (
        !best ||
        (switchTarget !== null && best.switchTarget === null) ||
        (Boolean(switchTarget) === Boolean(best.switchTarget) && edgeGap < best.edgeGap)
      ) {
        best = { side, edgeGap, inForkApron, switchTarget };
      }
    }

    return best;
  }

  /**
   * Advance along `branchId` by `ds`, seamlessly wrapping on `main` or auto-merging back
   * onto `main` at `mergeS` (or backing out at `forkS`) with world-space lateral continuity.
   */
  stepBranch(branchId: string, s: number, ds: number, lateralX = 0): BranchStepResult {
    if (branchId === 'main') {
      if (!this.isClosed) {
        const nextMainS = clamp(s + ds, 0, this.mainLength);
        return {
          branchId: 'main',
          s: nextMainS,
          lateralX,
          merged: false,
          overflowS: Math.max(0, s + ds - this.mainLength),
        };
      }
      return {
        branchId: 'main',
        s: this.wrapS(s + ds),
        lateralX,
        merged: false,
        overflowS: 0,
      };
    }

    const branch = this.branchMap.get(branchId);
    if (!branch) {
      throw new Error(`Unknown spline branch "${branchId}"`);
    }

    const nextS = s + ds;
    const parentId = branch.parent;
    const parentTrack = this.requireTrack(parentId);

    if (nextS >= branch.totalLength) {
      if (branch.exitOnly) {
        return {
          branchId: branch.id,
          s: branch.totalLength,
          lateralX,
          merged: false,
          overflowS: nextS - branch.totalLength,
        };
      }
      const overflowS = nextS - branch.totalLength;
      const branchEnd = this.sample(branch.id, branch.totalLength);
      const worldX = branchEnd.pos[0] + branchEnd.right[0] * lateralX;
      const worldY = branchEnd.pos[1] + branchEnd.right[1] * lateralX;
      const worldZ = branchEnd.pos[2] + branchEnd.right[2] * lateralX;

      const parentMerge = this.sample(parentId, branch.mergeS);
      const dx = worldX - parentMerge.pos[0];
      const dy = worldY - parentMerge.pos[1];
      const dz = worldZ - parentMerge.pos[2];
      const mergedLateralX =
        dx * parentMerge.right[0] + dy * parentMerge.right[1] + dz * parentMerge.right[2];
      const mergedS = parentTrack.closed
        ? this.wrapS(branch.mergeS + overflowS)
        : clamp(branch.mergeS + overflowS, 0, parentTrack.totalLength);

      return {
        branchId: parentId,
        s: mergedS,
        lateralX: mergedLateralX,
        merged: true,
        overflowS,
      };
    }

    if (nextS < 0) {
      const branchStart = this.sample(branch.id, 0);
      const worldX = branchStart.pos[0] + branchStart.right[0] * lateralX;
      const worldY = branchStart.pos[1] + branchStart.right[1] * lateralX;
      const worldZ = branchStart.pos[2] + branchStart.right[2] * lateralX;

      const parentFork = this.sample(parentId, branch.forkS);
      const dx = worldX - parentFork.pos[0];
      const dy = worldY - parentFork.pos[1];
      const dz = worldZ - parentFork.pos[2];
      const forkLateralX =
        dx * parentFork.right[0] + dy * parentFork.right[1] + dz * parentFork.right[2];
      const backedS = parentTrack.closed
        ? this.wrapS(branch.forkS + nextS)
        : clamp(branch.forkS + nextS, 0, parentTrack.totalLength);

      return {
        branchId: parentId,
        s: backedS,
        lateralX: forkLateralX,
        merged: true,
        overflowS: nextS,
      };
    }

    return {
      branchId: branch.id,
      s: nextS,
      lateralX,
      merged: false,
      overflowS: 0,
    };
  }

  /**
   * Compute C1-smooth climate blend weights across zone boundaries (50-80m buffer)
   * with full wrap-around continuity from zone 15 back into zone 0.
   */
  climateBlendAt(s: number): ClimateBlend {
    const wrapped = this.wrapS(s);
    const zones = this.data.zones;
    const count = zones.length;
    const curr = this.getZoneAt(wrapped);
    const prev = this.isClosed
      ? zones[(curr.index + count - 1) % count]
      : curr.index > 0
        ? zones[curr.index - 1]
        : curr;
    const next = this.isClosed
      ? zones[(curr.index + 1) % count]
      : curr.index + 1 < count
        ? zones[curr.index + 1]
        : curr;

    if (!prev || !next) {
      return { primarySlug: curr.slug, secondarySlug: curr.slug, weight: 0 };
    }

    const currLen = curr.endS - curr.startS;
    const prevLen = prev.endS - prev.startS;
    const nextLen = next.endS - next.startS;

    // Symmetric half-buffer on each side of a boundary ensures identical C1 value & slope across the seam.
    const prevHalf = Math.min(
      (prev.blendMeters + curr.blendMeters) * 0.25,
      prevLen * 0.5,
      currLen * 0.5,
    );
    const nextHalf = Math.min(
      (curr.blendMeters + next.blendMeters) * 0.25,
      currLen * 0.5,
      nextLen * 0.5,
    );

    const distFromStart = wrapped - curr.startS;
    if (prevHalf > EPS && distFromStart < prevHalf) {
      const u = 0.5 + 0.5 * (distFromStart / prevHalf);
      return {
        primarySlug: curr.slug,
        secondarySlug: prev.slug,
        weight: 1 - smoothstep(u),
      };
    }

    const distToEnd = curr.endS - wrapped;
    if (nextHalf > EPS && distToEnd < nextHalf) {
      const u = 0.5 - 0.5 * (distToEnd / nextHalf);
      return {
        primarySlug: curr.slug,
        secondarySlug: next.slug,
        weight: smoothstep(u),
      };
    }

    return {
      primarySlug: curr.slug,
      secondarySlug: curr.slug,
      weight: 0,
    };
  }

  /**
   * Windowed 3D local projection onto `branchId` around `hintS`.
   * Both arc-length windowing and full 3D Euclidean distance prevent stacked overpasses
   * at identical XZ coordinates from ever snapping to the wrong deck.
   */
  projectNear(
    branchId: string,
    hintS: number,
    worldX: number,
    worldY: number,
    worldZ: number,
    windowRadius = DEFAULT_PROJECT_WINDOW_RADIUS,
  ): SplineProjection {
    const track = this.requireTrack(branchId);
    const samples = track.samples;
    const sampleCount = samples.length;
    const first = samples[0];
    const last = samples[sampleCount - 1];
    if (!first || !last) {
      throw new Error(`Spline branch "${branchId}" has no samples`);
    }

    const normalizedHint = track.closed ? this.wrapS(hintS) : clamp(hintS, 0, track.totalLength);
    const maxRadius = track.closed ? track.totalLength * 0.25 : track.totalLength;
    const radius = clamp(windowRadius, 0, maxRadius);

    const hasClosingSegment = track.closed && last.s < track.totalLength - EPS;
    const segmentCount = hasClosingSegment ? sampleCount : sampleCount - 1;

    let bestDistSq = Infinity;
    let bestS = normalizedHint;

    const testSegment = (a: SplineSample, b: SplineSample, sA: number, segLen: number): void => {
      const abx = b.pos[0] - a.pos[0];
      const aby = b.pos[1] - a.pos[1];
      const abz = b.pos[2] - a.pos[2];
      const apx = worldX - a.pos[0];
      const apy = worldY - a.pos[1];
      const apz = worldZ - a.pos[2];
      const lenSq = abx * abx + aby * aby + abz * abz;
      const t = lenSq > 1e-12 ? clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1) : 0;

      const qx = a.pos[0] + abx * t;
      const qy = a.pos[1] + aby * t;
      const qz = a.pos[2] + abz * t;
      const dx = worldX - qx;
      const dy = worldY - qy;
      const dz = worldZ - qz;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        const candidateS = sA + t * segLen;
        bestS = track.closed ? this.wrapS(candidateS) : clamp(candidateS, 0, track.totalLength);
      }
    };

    for (let i = 0; i < segmentCount; i += 1) {
      const a = samples[i];
      const b = i + 1 < sampleCount ? samples[i + 1] : first;
      if (!a || !b) continue;

      const sA = a.s;
      const segLen = i + 1 < sampleCount ? b.s - a.s : track.totalLength - a.s;
      const midS = sA + segLen * 0.5;
      const halfSeg = segLen * 0.5;

      const distToWindow = track.closed
        ? Math.abs(this.signedDeltaMain(normalizedHint, midS))
        : Math.abs(midS - normalizedHint);

      if (distToWindow <= radius + halfSeg + EPS) {
        testSegment(a, b, sA, segLen);
      }
    }

    // Guarantee at least the segment containing hintS is evaluated even if radius is 0.
    if (!Number.isFinite(bestDistSq)) {
      const idx = findSegmentIndex(samples, normalizedHint);
      const a = samples[idx] ?? first;
      const isClosing = idx === sampleCount - 1 && hasClosingSegment;
      const b = isClosing ? first : (samples[idx + 1] ?? last);
      const segLen = isClosing ? track.totalLength - a.s : Math.max(0, b.s - a.s);
      testSegment(a, b, a.s, segLen);
    }

    const frame = this.sample(branchId, bestS);
    const dx = worldX - frame.pos[0];
    const dy = worldY - frame.pos[1];
    const dz = worldZ - frame.pos[2];
    const lateralX = dx * frame.right[0] + dy * frame.right[1] + dz * frame.right[2];
    const verticalY = dx * frame.up[0] + dy * frame.up[1] + dz * frame.up[2];

    return {
      branchId,
      s: bestS,
      lateralX,
      verticalY,
      distance: Math.sqrt(bestDistSq),
      frame,
    };
  }

  /** Return the canonical spawn point on the main loop for a given zone slug. */
  spawnForZone(slug: ZoneSlug): SpawnPoint {
    const zone = this.getZoneBySlug(slug);
    const frame = this.sample('main', zone.spawnS);
    return {
      slug: zone.slug,
      name: zone.name,
      zoneIndex: zone.index,
      branchId: 'main',
      s: zone.spawnS,
      frame,
    };
  }

  /** Pick a uniform random spawn point across all 16 zones using the provided RNG (defaults to Math.random). */
  randomSpawn(rng: () => number = Math.random): SpawnPoint {
    const zones = this.data.zones;
    const raw = rng();
    const clamped = clamp(Number.isFinite(raw) ? raw : 0, 0, 1 - Number.EPSILON);
    const index = Math.min(zones.length - 1, Math.floor(clamped * zones.length));
    const zone = zones[index];
    if (!zone) {
      throw new Error('RouteSplinesData contains no zones');
    }
    return this.spawnForZone(zone.slug);
  }

  /**
   * Pick a random starting point from curated wide, ground-surface scenic spots on the main road
   * (avoiding tunnels, narrow bridges, or fork mouths; avoids repeating `excludeSlug` when possible).
   */
  curatedRandomSpawn(excludeSlug?: ZoneSlug, rng: () => number = Math.random): SpawnPoint {
    const valid = CURATED_ISLAND1_START_ZONES.filter((slug) => {
      const z = this.zoneBySlug.get(slug);
      if (!z) return false;
      const f = this.sample('main', z.spawnS);
      return f.surface === 'ground';
    });
    if (valid.length === 0) {
      return this.spawnForZone(this.data.zones[0]?.slug ?? 'beach');
    }
    const pool =
      excludeSlug && valid.length > 1 ? valid.filter((slug) => slug !== excludeSlug) : valid;
    const raw = rng();
    const clamped = clamp(Number.isFinite(raw) ? raw : 0, 0, 1 - Number.EPSILON);
    const picked = pool[Math.min(pool.length - 1, Math.floor(clamped * pool.length))] ?? valid[0];
    return this.spawnForZone(picked);
  }
}
