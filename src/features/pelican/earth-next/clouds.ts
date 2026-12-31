import * as T from 'three';

// Two decorrelated wind fields. Linear filtering reconstructs wave slopes
// without evaluating eight lattice hashes per octave and fragment.
export function weatherField() {
  const data = new Uint8Array(256 * 256 * 2);
  let seed = 157;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const field = new T.DataTexture(data, 256, 256, T.RGFormat);
  field.magFilter = field.minFilter = T.LinearFilter;
  field.wrapS = field.wrapT = T.RepeatWrapping;
  field.needsUpdate = true;
  return field;
}

// Far cumulus banks are stationary in elevation, with a slow drift in
// azimuth. Project overlapping ellipsoids once, then relight their visible
// surface at runtime. One turn wraps exactly at the longitude seam.
export function cloudRelief() {
  const width = 2048;
  const height = 384;
  const size = width * height;
  const relief = new Float32Array(size);
  const pixels = new Uint8Array(size * 4);
  let seed = 6025;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const bank = (cx: number, cy: number, rx: number, ry: number, depth: number) => {
    const first = Math.max(0, Math.floor(cy - ry));
    const last = Math.min(height, Math.ceil(cy + ry));
    for (let y = first; y < last; y++) {
      const chord = 1 - ((y - cy) / ry) ** 2;
      for (let x = Math.floor(cx - rx); x < cx + rx; x++) {
        const d = chord - ((x - cx) / rx) ** 2;
        if (d <= 0) continue;
        const i = y * width + (x & (width - 1));
        const front = Math.sqrt(d) * Math.min(rx, ry) + depth;
        // A small fillet softens the joins without erasing the lobes.
        const h = Math.max(0, 3 - Math.abs(front - relief[i]));
        relief[i] = Math.max(front, relief[i]) + (h * h) / 12;
      }
    }
  };

  for (let row = 0; row < 2; row++) {
    let x = 0;
    while (x < width) {
      const span = (row ? 128 : 75) * (0.53 + random());
      const base = row ? 50 + 83 * random() : 9 + 25 * random();
      const rise = span * (0.21 + 0.57 * random());
      const center = x + span;
      bank(center, base, span, 0.132 * span, 0);
      for (let j = -6; j <= 6; j++) {
        const t = j / 7;
        const r = span * (0.12 + 0.16 * random()) * (1 - 0.51 * Math.abs(t));
        const top = base + rise * (1 - Math.abs(t)) * (0.62 + 0.37 * random());
        const cx = center + t * span;
        bank(cx, (base + top) / 2, r, (top - base) / 2 + r * 0.41, 0);
        bank(cx, top, r * 1.21, r, 0);
        for (let k = 0; k < 4; k++) {
          const small = (0.27 + random() * 0.42) * r;
          const a = random() * Math.PI;
          bank(cx + r * Math.cos(a), top + 0.67 * r * Math.sin(a), small, small * 0.93, 0);
        }
        bank(cx, base + (top - base) * random(), r * 1.29, r * 0.76, r * 0.45);
      }
      x += 2 * span + (row ? 76 : 22) * random();
    }
  }

  // RG stores tangent normals, B the optical thickness and A the mask.
  for (let i = width; i < size - width; i++) {
    if (!relief[i]) continue;
    const x = i % width;
    const dx =
      relief[x === 0 ? i + width - 1 : i - 1] - relief[x === width - 1 ? i - width + 1 : i + 1];
    const dy = relief[i - width] - relief[i + width];
    const scale = 127 / Math.sqrt(6 + dx * dx + dy * dy);
    pixels[4 * i] = 128 + dx * scale;
    pixels[4 * i + 1] = 128 + dy * scale;
    pixels[4 * i + 2] = Math.min(255, relief[i] * 5.5);
    pixels[4 * i + 3] = Math.min(255, relief[i] * 73);
  }
  const sheet = new T.DataTexture(pixels, width, height);
  sheet.wrapS = T.RepeatWrapping;
  sheet.magFilter = T.LinearFilter;
  sheet.minFilter = T.LinearMipmapLinearFilter;
  sheet.generateMipmaps = true;
  sheet.needsUpdate = true;
  return sheet;
}
