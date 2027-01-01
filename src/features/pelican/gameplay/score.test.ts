import { expect, it } from 'vitest';
import { RideScore } from './score';

const empty = {
  fish: 0,
  goldFish: 0,
  bolts: 0,
  chilis: 0,
  rockets: 0,
  magnets: 0,
  rings: 0,
  tokens: [],
  padHit: false,
  springHit: false,
  obstacleSide: 0,
};

it('counts every fish, each power-up kind once per tick and each zone once per ride', () => {
  const tally = new RideScore();
  tally.collect({ ...empty, fish: 3, goldFish: 2, bolts: 2, chilis: 1, rockets: 1, magnets: 1 });
  expect(tally.fishCount).toBe(5);
  expect(tally.score).toBe(310);
  expect(tally.collectToken('beach')).toBe(true);
  expect(tally.collectToken('beach')).toBe(false);
  expect(tally.score).toBe(430);
  tally.reset();
  expect(tally.score).toBe(0);
  expect(tally.collectToken('beach')).toBe(true);
});
it('pauses combo expiry and awards rings in arrival order', () => {
  const tally = new RideScore();
  tally.collect({ ...empty, rings: 1 });
  tally.tick(3, false);
  tally.collect({ ...empty, rings: 2 });
  expect(tally.comboPoints).toBe(160);
  tally.tick(3, true);
  expect(tally.comboPoints).toBe(0);
  tally.collect({ ...empty, rings: 1 });
  expect(tally.score).toBe(200);
  expect(tally.ringCount).toBe(4);
});
