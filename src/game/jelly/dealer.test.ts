import { expect, it } from 'vitest';
import { createDealer } from './dealer';

it('refills the tile and side bags with their original distributions', () => {
  const dealer = createDealer();
  for (let round = 0; round < 3; round++) {
    expect(Array.from({ length: 12 }, dealer.value).sort()).toEqual([
      2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8,
    ]);
    expect(Array.from({ length: 4 }, dealer.side).sort()).toEqual([-1, -1, 1, 1]);
  }
});
