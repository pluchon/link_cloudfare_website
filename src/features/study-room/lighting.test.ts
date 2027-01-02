import { readLocal, STORAGE_KEYS, writeLocal } from '@shared/utils/storage';
import { describe, expect, it, vi } from 'vitest';
import { createDayCycle, nextPhase, roomPhase, themeForPhase } from './day-cycle';
import { createAtmosphere, evaluateShadowRefresh, lampLevel } from './lighting';

describe('study-room lighting', () => {
  it('remembers only sunset on a light page and respects explicit site changes', () => {
    expect(roomPhase('light', null)).toBe('day');
    expect(roomPhase('light', '1')).toBe('sunset');
    expect(roomPhase('light', '0')).toBe('day');
    expect(roomPhase('light', 'invalid')).toBe('day');
    expect(roomPhase('dark', '1')).toBe('night');
    expect(roomPhase('dark', null)).toBe('night');
    expect(themeForPhase('day')).toBe('light');
    expect(themeForPhase('sunset')).toBe('light');
    expect(themeForPhase('night')).toBe('dark');
  });

  it('keeps cycling locally when the browser denies persistent storage', () => {
    const deny = () => {
      throw new Error('Access denied');
    };
    vi.stubGlobal('localStorage', { getItem: deny, setItem: deny });
    try {
      const initial = roomPhase('light', readLocal(STORAGE_KEYS.sunset));
      const cycle = createDayCycle(initial);
      let phase = initial;
      for (const target of ['sunset', 'night', 'day'] as const) {
        phase = nextPhase[phase];
        writeLocal(STORAGE_KEYS.theme, themeForPhase(phase));
        writeLocal(STORAGE_KEYS.sunset, phase === 'sunset' ? '1' : '0');
        cycle.retarget(phase);
        cycle.advance(2, false);
        expect(cycle.weights[target]).toBe(1);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('advances exactly one stop and rests on arrival', () => {
    expect(nextPhase.day).toBe('sunset');
    expect(nextPhase.sunset).toBe('night');
    expect(nextPhase.night).toBe('day');
    const cycle = createDayCycle('sunset');
    expect(cycle.moving).toBe(false);
    expect(cycle.weights).toEqual({ day: 0, sunset: 1, night: 0 });
    expect(cycle.advance(1, false)).toBe(false);
    cycle.retarget('night');
    expect(cycle.moving).toBe(true);
    expect(cycle.advance(2, false)).toBe(true);
    expect(cycle.weights).toEqual({ day: 0, sunset: 0, night: 1 });
    expect(cycle.advance(1, false)).toBe(false);
  });

  it('does not pass through sunset when returning to day', () => {
    const cycle = createDayCycle('night');
    cycle.retarget('day');
    cycle.advance(0.825, false);
    expect(cycle.weights.day).toBeCloseTo(0.5);
    expect(cycle.weights.sunset).toBe(0);
    expect(cycle.weights.night).toBeCloseTo(0.5);
    cycle.advance(1, false);
    expect(cycle.weights.day).toBe(1);
  });

  it('retargets continuously and preserves energy on repeated taps', () => {
    const cycle = createDayCycle('day');
    cycle.retarget('sunset');
    cycle.advance(0.7, false);
    const start = { ...cycle.weights };
    expect(start.sunset).toBeGreaterThan(0);
    expect(start.day).toBeGreaterThan(0);
    cycle.retarget('night');
    expect(cycle.weights).toEqual(start);
    for (let i = 0; i < 20; i++) {
      cycle.advance(0.05, false);
      const { day, sunset, night } = cycle.weights;
      expect(day + sunset + night).toBeCloseTo(1);
      expect(Math.min(day, sunset, night)).toBeGreaterThanOrEqual(0);
      expect(Math.max(day, sunset, night)).toBeLessThanOrEqual(1);
    }
    cycle.retarget('day');
    cycle.advance(2, false);
    expect(cycle.weights).toEqual({ day: 1, sunset: 0, night: 0 });
  });

  it('settles in one frame with reduced motion', () => {
    const cycle = createDayCycle('night');
    cycle.retarget('day');
    expect(cycle.advance(0, true)).toBe(true);
    expect(cycle.moving).toBe(false);
    expect(cycle.weights.day).toBe(1);
    expect(cycle.advance(0, true)).toBe(false);
  });

  it('projects the setting sun through the opening above the middle rail', () => {
    const atmosphere = createAtmosphere();
    const day = atmosphere(createDayCycle('day').weights, 0);
    const dusk = atmosphere(createDayCycle('sunset').weights, 0);
    const x = dusk.sunDirX * (2.35 + 3.555);
    const y = 1.56 + dusk.sunDirY * (2.35 + 3.555);
    expect(x).toBeGreaterThan(-2);
    expect(x).toBeLessThan(-1.3);
    expect(y).toBeGreaterThan(2.18);
    expect(y).toBeLessThan(2.7);
    expect(dusk.sunDirY).toBeLessThan(day.sunDirY);
    expect(dusk.sunIntensity).toBeGreaterThan(day.sunIntensity);
    expect(dusk.sunColor.r).toBeGreaterThan(dusk.sunColor.b);
  });

  it('reuses daytime ambient lighting behind curtains and leaves lamps under manual control', () => {
    const atmosphere = createAtmosphere();
    const day = createDayCycle('day').weights;
    const sunset = createDayCycle('sunset').weights;
    const night = createDayCycle('night').weights;
    const closed = atmosphere(day, 1);
    const dusk = atmosphere(sunset, 1);
    expect(dusk.hemiIntensity).toBe(closed.hemiIntensity);
    expect(dusk.lightMapIntensity).toBe(closed.lightMapIntensity);
    expect(dusk.exposure).toBe(closed.exposure);
    expect(atmosphere(night, 0).exposure).toBeLessThan(dusk.exposure);
    expect(lampLevel(day, 0, 'auto')).toBe(0);
    expect(lampLevel(sunset, 0, 'auto')).toBeGreaterThan(0);
    expect(lampLevel(night, 0, 'auto')).toBe(1);
    expect(lampLevel(sunset, 1, 'auto')).toBe(lampLevel(day, 1, 'auto'));
    for (const weights of [day, sunset, night]) {
      expect(lampLevel(weights, 0, 'on')).toBe(1);
      expect(lampLevel(weights, 1, 'off')).toBe(0);
    }
  });

  it('forces an immediate shadow-map refresh when curtain close enables unallocated lamp shadows', () => {
    // Reproduces daytime curtain close: sun has not moved, throttle window has not elapsed,
    // and desk/floor lamp flip castShadow from false -> true with no allocated shadow.map yet.
    expect(
      evaluateShadowRefresh({
        forceShadow: false,
        sunMoved: false,
        elapsedMs: 16,
        lights: [
          { prevCast: false, nextCast: true, hasMap: false },
          { prevCast: false, nextCast: true, hasMap: false },
          { prevCast: true, nextCast: true, hasMap: true },
        ],
      }),
    ).toEqual({ refreshNow: true, pending: false });

    // Steady-state curtain swing after maps exist must stay idle (no 60Hz shadow re-renders).
    expect(
      evaluateShadowRefresh({
        forceShadow: false,
        sunMoved: false,
        elapsedMs: 16,
        lights: [
          { prevCast: true, nextCast: true, hasMap: true },
          { prevCast: true, nextCast: true, hasMap: true },
          { prevCast: true, nextCast: true, hasMap: true },
        ],
      }),
    ).toEqual({ refreshNow: false, pending: false });

    // Sun-angle motion inside throttle window defers to pending instead of refreshing immediately.
    expect(
      evaluateShadowRefresh({
        forceShadow: false,
        sunMoved: true,
        elapsedMs: 32,
        lights: [{ prevCast: true, nextCast: true, hasMap: true }],
      }),
    ).toEqual({ refreshNow: false, pending: true });
  });
});
