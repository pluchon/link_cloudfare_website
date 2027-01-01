import { Vector3 } from 'three';

// One entry per portal theme. Direction, bright edge, shadow tint and noise seed.
// Choose the theme once per flight instead of mixing twenty vectors per fragment.
const themes = [
  [
    [-0.7035, 0.3518, -0.6172, 0.95, 0.25, 0.35, 0.3, 0.75, 0.9, 3],
    [0.7412, -0.1977, -0.6424, 0.25, 0.55, 0.95, 0.95, 0.5, 0.3, 11],
    [0.0995, 0.597, 0.796, 0.75, 0.3, 0.8, 0.4, 0.8, 0.7, 23],
  ],
  [
    [0.58, 0.36, 0.73, 0.96, 0.36, 0.64, 0.62, 0.48, 0.95, 5],
    [-0.72, 0.18, -0.67, 0.88, 0.54, 0.38, 0.82, 0.35, 0.78, 14],
    [-0.22, -0.64, 0.73, 0.55, 0.42, 0.94, 0.95, 0.62, 0.78, 27],
  ],
  [
    [0.44, 0.28, 0.85, 0.2, 0.82, 1, 0.98, 0.66, 0.28, 7],
    [-0.68, -0.22, 0.7, 0.32, 0.56, 1, 0.38, 0.94, 0.88, 19],
    [0.18, -0.58, -0.79, 0.95, 0.62, 0.24, 0.28, 0.78, 1, 29],
  ],
  [
    [-0.48, 0.42, 0.77, 0.2, 0.92, 0.64, 0.46, 0.84, 1, 9],
    [0.7, -0.26, -0.66, 0.92, 0.84, 0.42, 0.24, 0.76, 0.72, 21],
    [-0.34, 0.58, -0.74, 0.34, 0.86, 0.96, 0.68, 0.96, 0.62, 33],
  ],
  [
    [0.62, -0.32, -0.71, 1, 0.48, 0.32, 0.56, 0.52, 0.96, 12],
    [-0.64, 0.3, 0.71, 0.76, 0.44, 0.94, 0.96, 0.62, 0.44, 25],
    [0.28, 0.64, -0.71, 0.94, 0.42, 0.48, 0.64, 0.72, 1, 37],
  ],
] as const;

export const nebulae = themes.map((rows) => {
  const layers = rows.map(([x, y, z, r, g, b, c, m, t, seed]) => ({
    axis: new Vector3(x, y, z).normalize(),
    hot: new Vector3(r, g, b),
    cool: new Vector3(c, m, t),
    seed: Number(seed),
    gain: 1,
  }));
  layers.push({
    axis: new Vector3(-0.3002, -0.2502, 0.9207),
    hot: layers[0].hot.clone().multiplyScalar(0.9).addScalar(0.1),
    cool: layers[1].cool,
    seed: 31,
    gain: 0.85,
  });
  return layers;
});
