import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { lensPoint } from './warp';

it('keeps neighbouring station vertices continuous through alignment', () => {
  const eye = new Vector3(0, 0, 19);
  const vertex = new Vector3(0, 0, -45);
  const output = new Vector3();
  let previous = -Infinity;
  for (let i = -1200; i <= 1200; i++) {
    vertex.x = i / 100;
    lensPoint(vertex, eye, output);
    expect(output.distanceTo(eye)).toBeCloseTo(vertex.distanceTo(eye), 6);
    expect(output.x).toBeGreaterThan(previous);
    if (i > -1200) expect(output.x - previous).toBeLessThanOrEqual(0.02001);
    previous = output.x;
  }
});

it('leaves foreground geometry and the degenerate camera position alone', () => {
  const vertex = new Vector3(0.1, -0.2, 10);
  for (const z of [0, 19]) {
    expect(lensPoint(vertex, new Vector3(0, 0, z), new Vector3())).toEqual(vertex);
  }
});
