import type { ThemeMode } from './types';

export type RoomPhase = 'day' | 'sunset' | 'night';
export type DayWeights = Record<RoomPhase, number>;

export const nextPhase = { day: 'sunset', sunset: 'night', night: 'day' } as const;

export function roomPhase(mode: ThemeMode, saved: string | null): RoomPhase {
  if (mode === 'dark') return 'night';
  return saved === '1' ? 'sunset' : 'day';
}

export function themeForPhase(phase: RoomPhase): ThemeMode {
  return phase === 'night' ? 'dark' : 'light';
}

const duration = 1.65;
const phases = ['day', 'sunset', 'night'] as const;

export function createDayCycle(initial: RoomPhase) {
  const weights: DayWeights = { day: 0, sunset: 0, night: 0 };
  weights[initial] = 1;
  const start = { ...weights };
  let target = initial;
  let elapsed = duration;

  return {
    weights,
    get moving() {
      return elapsed < duration;
    },
    retarget(phase: RoomPhase) {
      if (phase === target) return;
      Object.assign(start, weights);
      target = phase;
      elapsed = 0;
    },
    advance(dt: number, reducedMotion: boolean) {
      if (elapsed >= duration) return false;
      elapsed = reducedMotion ? duration : Math.min(elapsed + dt, duration);
      const t = elapsed / duration;
      const blend = t * t * (3 - 2 * t);
      for (const phase of phases) {
        weights[phase] = start[phase] * (1 - blend) + (phase === target ? blend : 0);
      }
      return true;
    },
  };
}
