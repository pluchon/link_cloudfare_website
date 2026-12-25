import { describe, expect, it } from 'vitest';
import {
  COLLECTIBLE_RESPAWN_DELAY_SEC,
  COLLECTIBLE_RESPAWN_DIST_M,
  shouldRespawnClosedLoopItem,
} from './island-world';

describe('shouldRespawnClosedLoopItem (Lap 2+ progressive collectible respawn)', () => {
  it('never respawns on open expedition tracks (e.g., Island 2)', () => {
    expect(
      shouldRespawnClosedLoopItem(
        false,
        10,
        10 + COLLECTIBLE_RESPAWN_DELAY_SEC + 30,
        0,
        0,
        COLLECTIBLE_RESPAWN_DIST_M + 100,
        0,
      ),
    ).toBe(false);
  });

  it('never respawns uncollected items or items collected too recently', () => {
    expect(shouldRespawnClosedLoopItem(true, -1, 100, 0, 0, 300, 0)).toBe(false);
    expect(
      shouldRespawnClosedLoopItem(
        true,
        50,
        50 + COLLECTIBLE_RESPAWN_DELAY_SEC - 0.5,
        0,
        0,
        COLLECTIBLE_RESPAWN_DIST_M + 50,
        0,
      ),
    ).toBe(false);
  });

  it('waits until the rider is far enough away in XZ to avoid visible pop-in', () => {
    const readyTime = 10 + COLLECTIBLE_RESPAWN_DELAY_SEC + 5;
    expect(
      shouldRespawnClosedLoopItem(true, 10, readyTime, 0, 0, COLLECTIBLE_RESPAWN_DIST_M - 5, 0),
    ).toBe(false);
    expect(
      shouldRespawnClosedLoopItem(true, 10, readyTime, 0, 0, COLLECTIBLE_RESPAWN_DIST_M, 0),
    ).toBe(true);
  });

  it('handles items collected at simTime = 0 cleanly', () => {
    expect(
      shouldRespawnClosedLoopItem(
        true,
        0,
        COLLECTIBLE_RESPAWN_DELAY_SEC,
        10,
        -20,
        10 + COLLECTIBLE_RESPAWN_DIST_M,
        -20,
      ),
    ).toBe(true);
  });
});
