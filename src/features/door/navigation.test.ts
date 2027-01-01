import { DOOR_STAR_NODES } from '@features/door/cosmos/nodes';
import { probeKeys } from '@features/door/probes';
import { expect, it } from 'vitest';
import { U_FREE, U_STARMAP_UI } from './constants';
import { backDestination } from './navigation';

it('returns from a galaxy via the star map and base before the deck', () => {
  expect(backDestination('free', false, U_FREE)).toBe('map');
  expect(backDestination('free', false, U_STARMAP_UI)).toBe('base');
  expect(backDestination('free', true, U_FREE)).toBe('deck');
  expect(backDestination('docked', true, U_FREE)).toBe('deck');
  expect(backDestination('diving', true, U_FREE)).toBe('stay');
});
it('keeps the five probes distinct from the five navigation hubs', () => {
  expect(probeKeys).toEqual(['project', 'tool', 'explore', 'daily', 'xiaomeng']);
  expect(DOOR_STAR_NODES.map((n) => n.id).sort()).toEqual([
    'about',
    'base',
    'gallery',
    'game',
    'tags',
  ]);
});
