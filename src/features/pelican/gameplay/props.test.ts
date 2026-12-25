import { expect, it } from 'vitest';
import { CHARACTERS } from '../rider/characters';
import { buildRider } from '../rider/fallback-rider';
import type { PropKind } from './prop-types';
import { buildProp } from './props';

const landmarks: Record<PropKind, true> = {
  parasol: true,
  surfboard: true,
  sailboat: true,
  flowerPink: true,
  flowerYellow: true,
  flowerBlue: true,
  stoneLantern: true,
  kite: true,
  mushroom: true,
  lotus: true,
  lotusBloom: true,
  reeds: true,
  hay: true,
  pumpkin: true,
  lanternFloat: true,
  sailboatLit: true,
  shroomGlow: true,
  flagRed: true,
  flagBlue: true,
};

it.each(Object.keys(landmarks) as PropKind[])('builds %s with vertex normals', (kind) => {
  const parts = Object.values(buildProp(kind));
  expect(parts.length).toBeGreaterThan(0);
  for (const geometry of parts) {
    expect(geometry.getAttribute('normal').count).toBe(geometry.getAttribute('position').count);
    geometry.dispose();
  }
});

it.each(CHARACTERS)('animates fallback rider $kind without the old bike simulation', ({ kind }) => {
  const rider = buildRider(kind);
  try {
    rider.update(
      {
        lean: 0,
        spin: 1,
        squash: 0,
        v: 12,
        grounded: true,
        rushing: false,
        finished: false,
        rescue: 0,
      },
      1 / 60,
      0,
    );
    rider.group.updateMatrixWorld(true);
    rider.group.traverse((node) =>
      expect(node.matrixWorld.elements.every(Number.isFinite)).toBe(true),
    );
  } finally {
    rider.dispose();
  }
});
