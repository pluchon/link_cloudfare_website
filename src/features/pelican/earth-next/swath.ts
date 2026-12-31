import * as T from 'three';
import atmosphere from './atmosphere.glsl?raw';
import type { Illumination } from './materials';
import fragment from './swath.frag.glsl?raw';
import vertexShader from './swath.vert.glsl?raw';

// Paint once per species. The curved stems, loose petals and scalloped edges
// share a transparent silhouette. No per-frame canvas work or asset requests.
function paint(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法绘制花团');
  const lavender = name.startsWith('FloretLavender');
  const colors = lavender
    ? ['#7740ae', '#ac6af4', '#dbbaff']
    : name.startsWith('FloretRose')
      ? ['#d73661', '#ff7497', '#ffcfda']
      : name.startsWith('FloretDaisy')
        ? ['#edb82d', '#fff7ce', '#ffffff']
        : ['#ec9225', '#ffda27', '#fff884'];
  let seed = 129;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const dab = (x: number, y: number, w: number, h: number, a: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, a, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < 102; i++) {
    const x = 13 + random() * 230;
    const y =
      13 + random() * 38 + ((x - 128) / 118) ** 2 * 35 + (28 * i) / 102 + 7 * Math.sin(x * 0.084);
    const root = 128 + (x - 128) * 0.67;
    ctx.beginPath();
    ctx.moveTo(root, 161);
    ctx.quadraticCurveTo(root + random() * 35 - 12, 106, x, y);
    ctx.strokeStyle = i % 3 ? '#6fa738' : '#578644';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    dab((root + x) / 2, 92 + random() * 42, 4, 19, random() - 0.5, i % 2 ? '#87b641' : '#629339');
    if (lavender) {
      for (let j = 0; j < 5; j++)
        dab(x + j * 0.63, y + j * 3.7, 4.2 + j * 0.28, 4.9, 0.4, colors[2 - Math.floor(j / 2)]);
    } else {
      dab(x, y, 10, 7, 0, colors[0]);
      for (let j = 0; j < 5; j++)
        dab(
          x + 6 * Math.cos(j * 1.26),
          y - 2 + 5 * Math.sin(j * 1.26),
          5,
          4,
          j,
          colors[j === 4 ? 2 : 1],
        );
      dab(x, y, 3, 2, 0, '#ffe186');
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function swathMaterial(
  name: string,
  maps: Map<string, T.Texture>,
  illumination: Illumination,
  reach: T.IUniform<number>,
) {
  const map = paint(name);
  maps.set(name, map);
  return new T.ShaderMaterial({
    uniforms: { ...illumination, reach, petals: { value: map } },
    side: T.DoubleSide,
    vertexShader,
    fragmentShader: atmosphere + fragment,
  });
}
