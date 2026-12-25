import { expect, it } from 'vitest';

const sources = import.meta.glob<string>(
  [
    '../cosmos/shaders/*.glsl',
    '../../features/study-room/shaders/*.glsl',
    '../../features/door/shaders/*.glsl',
  ],
  { query: '?raw', import: 'default', eager: true },
);
it('checks GLSL numeric smoothstep boundaries', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(15);
  for (const [name, src] of Object.entries(sources)) {
    for (const m of src.matchAll(/smoothstep\(\s*(-?[\d.]+),\s*(-?[\d.]+),/g)) {
      expect(Number(m[1]), `${name} ${m[0]}`).toBeLessThan(Number(m[2]));
    }
  }
});
