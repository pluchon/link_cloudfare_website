import { expect, it } from 'vitest';

const sources = import.meta.glob<string>(['./study-room/shaders/*.glsl', './door/**/*.glsl'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
it('checks GLSL numeric smoothstep boundaries', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(15);
  for (const module of ['door/cosmos/shaders', 'door/shaders', 'study-room/shaders']) {
    expect(
      Object.keys(sources).some((name) => name.startsWith(`./${module}/`)),
      module,
    ).toBe(true);
  }
  for (const [name, src] of Object.entries(sources)) {
    for (const m of src.matchAll(/smoothstep\(\s*(-?[\d.]+),\s*(-?[\d.]+),/g)) {
      expect(Number(m[1]), `${name} ${m[0]}`).toBeLessThan(Number(m[2]));
    }
  }
});
