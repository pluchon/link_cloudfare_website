export type LaunchPhase = 'transform' | 'ignition' | 'ascent' | 'cloud-flash' | 'complete';

export interface LaunchKeyframe {
  readonly t: number;
  readonly forwardMeters: number;
  readonly altitudeMeters: number;
  readonly pitchRad: number;
  readonly exhaust: number;
  readonly fovDeg: number;
  readonly camBackMeters: number;
  readonly camHeightMeters: number;
  readonly camSideMeters: number;
  readonly shakeAmp: number;
  readonly whiteout: number;
}

export interface LaunchSample {
  readonly phase: LaunchPhase;
  readonly progress: number;
  readonly forwardMeters: number;
  readonly altitudeMeters: number;
  readonly pitchRad: number;
  readonly exhaust: number;
  readonly fovDeg: number;
  readonly camBackMeters: number;
  readonly camHeightMeters: number;
  readonly camSideMeters: number;
  readonly shakeAmp: number;
  readonly whiteout: number;
  /** Lowpass filter blend in [0, 1] as the bike pierces the 600m cloud deck. */
  readonly cloudMuffle: number;
  readonly transformActive: boolean;
  /** True at white-flash peak (`altitude >= 600m`) -> hard-dispose ground scene VRAM! */
  readonly shouldDisposeIsland: boolean;
  readonly completed: boolean;
}

export const LAUNCH_DURATION_SECONDS = 6.8;
export const LAUNCH_REDUCED_DURATION_SECONDS = 2.4;
export const LAUNCH_PEAK_DISPOSE_T = 0.88;

/**
 * Spec v2.1 Section 5 Launch Choreography Keyframes:
 * - 0.00 -> 0.06 : Instant Space_Helmet (transparent visor) + Rocket_Wings 0.3s spring pop-in
 * - 0.06 -> 0.78 : Blue-gold thruster ignition & unobstructed skyward climb toward 600m cloud deck
 * - 0.78 -> 1.00 : Exact 1.50s (0.22 * 6.8s) 600m dense white cloud flash + lowpass engine fade;
 *                  at peak whiteout (t = 0.88, ~612m), ground island & bridge VRAM is hard-disposed!
 */
export const LAUNCH_KEYFRAMES: readonly LaunchKeyframe[] = [
  {
    t: 0.0,
    forwardMeters: 0,
    altitudeMeters: 0,
    pitchRad: 0.22,
    exhaust: 0.0,
    fovDeg: 60,
    camBackMeters: 9.0,
    camHeightMeters: 2.8,
    camSideMeters: 0.0,
    shakeAmp: 0.0,
    whiteout: 0.0,
  },
  {
    t: 0.06,
    forwardMeters: 16,
    altitudeMeters: 5.5,
    pitchRad: 0.38,
    exhaust: 0.35,
    fovDeg: 62,
    camBackMeters: 10.4,
    camHeightMeters: 2.2,
    camSideMeters: 1.6,
    shakeAmp: 0.05,
    whiteout: 0.0,
  },
  {
    t: 0.18,
    forwardMeters: 54,
    altitudeMeters: 34,
    pitchRad: 0.84,
    exhaust: 1.0,
    fovDeg: 66,
    camBackMeters: 14.0,
    camHeightMeters: -2.2,
    camSideMeters: 3.8,
    shakeAmp: 0.12,
    whiteout: 0.0,
  },
  {
    t: 0.48,
    forwardMeters: 124,
    altitudeMeters: 215,
    pitchRad: 1.18,
    exhaust: 1.0,
    fovDeg: 71,
    camBackMeters: 18.5,
    camHeightMeters: -7.8,
    camSideMeters: 4.6,
    shakeAmp: 0.06,
    whiteout: 0.0,
  },
  {
    t: 0.78,
    forwardMeters: 172,
    altitudeMeters: 565,
    pitchRad: 1.34,
    exhaust: 1.0,
    fovDeg: 75,
    camBackMeters: 21.0,
    camHeightMeters: -10.4,
    camSideMeters: 3.0,
    shakeAmp: 0.08,
    whiteout: 0.06,
  },
  {
    t: 0.88,
    forwardMeters: 186,
    altitudeMeters: 612,
    pitchRad: 1.38,
    exhaust: 0.95,
    fovDeg: 77,
    camBackMeters: 22.0,
    camHeightMeters: -11.2,
    camSideMeters: 1.6,
    shakeAmp: 0.1,
    whiteout: 1.0,
  },
  {
    t: 1.0,
    forwardMeters: 202,
    altitudeMeters: 655,
    pitchRad: 1.42,
    exhaust: 0.65,
    fovDeg: 78,
    camBackMeters: 22.5,
    camHeightMeters: -11.5,
    camSideMeters: 0.6,
    shakeAmp: 0.0,
    whiteout: 1.0,
  },
];

function smoothstep01(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

export function launchDurationFor(reducedMotion: boolean): number {
  return reducedMotion ? LAUNCH_REDUCED_DURATION_SECONDS : LAUNCH_DURATION_SECONDS;
}

export function resolveLaunchPhase(progress: number): LaunchPhase {
  if (progress >= 1) return 'complete';
  if (progress >= 0.78) return 'cloud-flash';
  if (progress >= 0.18) return 'ascent';
  if (progress >= 0.06) return 'ignition';
  return 'transform';
}

export function evaluateLaunchTimeline(elapsedSec: number, reducedMotion = false): LaunchSample {
  const duration = launchDurationFor(reducedMotion);
  const progress = Math.max(0, Math.min(1, elapsedSec / Math.max(0.001, duration)));

  let a = LAUNCH_KEYFRAMES[0];
  let b = LAUNCH_KEYFRAMES[LAUNCH_KEYFRAMES.length - 1];
  for (let i = 0; i < LAUNCH_KEYFRAMES.length - 1; i += 1) {
    const k0 = LAUNCH_KEYFRAMES[i];
    const k1 = LAUNCH_KEYFRAMES[i + 1];
    if (k0 && k1 && progress >= k0.t && progress <= k1.t) {
      a = k0;
      b = k1;
      break;
    }
  }

  const safeA = a ?? LAUNCH_KEYFRAMES[0];
  const safeB = b ?? safeA;
  const span = Math.max(1e-5, safeB.t - safeA.t);
  const u = smoothstep01((progress - safeA.t) / span);
  const shakeScale = reducedMotion ? 0 : 1;
  const cloudMuffle = smoothstep01((progress - 0.72) / 0.24);

  return {
    phase: resolveLaunchPhase(progress),
    progress,
    forwardMeters: lerp(safeA.forwardMeters, safeB.forwardMeters, u),
    altitudeMeters: lerp(safeA.altitudeMeters, safeB.altitudeMeters, u),
    pitchRad: lerp(safeA.pitchRad, safeB.pitchRad, u),
    exhaust: lerp(safeA.exhaust, safeB.exhaust, u),
    fovDeg: lerp(safeA.fovDeg, safeB.fovDeg, u),
    camBackMeters: lerp(safeA.camBackMeters, safeB.camBackMeters, u),
    camHeightMeters: lerp(safeA.camHeightMeters, safeB.camHeightMeters, u),
    camSideMeters: lerp(safeA.camSideMeters, safeB.camSideMeters, u),
    shakeAmp: lerp(safeA.shakeAmp, safeB.shakeAmp, u) * shakeScale,
    whiteout: lerp(safeA.whiteout, safeB.whiteout, u),
    cloudMuffle,
    transformActive: true,
    shouldDisposeIsland: progress >= LAUNCH_PEAK_DISPOSE_T,
    completed: progress >= 1,
  };
}
