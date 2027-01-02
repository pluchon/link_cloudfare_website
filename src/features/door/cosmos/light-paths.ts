import { DataTexture, FloatType, RGBAFormat } from 'three';

// Schwarzschild units. One column per impact parameter, denser on both
// sides of the photon sphere. Never interpolate across the capture boundary.
export const CRITICAL_IMPACT = 1.5 * Math.sqrt(3);
const HALF = 192;
const ROWS = 160;
const STEP = 0.004;

export function impactAt(column: number) {
  const u = (column + 0.5) / HALF;
  const fraction = 1 - Math.abs(1 - u) ** 3;
  return CRITICAL_IMPACT * (u < 1 ? fraction : 1 / fraction);
}

// Integrate w = b/r from infinity to the horizon or first turning point.
// The outgoing branch is the reflection of the incoming one in azimuth.
function trace(b: number, samples: Float64Array) {
  const acceleration = (w: number) => w * ((1.5 * w) / b - 1);
  let w = 0,
    v = 1;
  samples[0] = 0;
  for (let i = 1; i < samples.length; i++) {
    const h = STEP / 2;
    const a1 = acceleration(w);
    const v2 = v + h * a1;
    const a2 = acceleration(w + h * v);
    const v3 = v + h * a2;
    const a3 = acceleration(w + h * v2);
    const v4 = v + STEP * a3;
    const a4 = acceleration(w + STEP * v3);
    const next = w + (STEP * (v + 2 * v2 + 2 * v3 + v4)) / 6;
    const speed = v + (STEP * (a1 + 2 * a2 + 2 * a3 + a4)) / 6;
    if (speed <= 0 || next >= b) {
      const fraction = speed <= 0 ? v / (v - speed) : (b - w) / (next - w);
      samples[i] = speed <= 0 ? w + h * fraction * v : b;
      return { end: i - 1 + fraction, last: i };
    }
    samples[i] = w = next;
    v = speed;
  }
  throw new Error('Light path did not converge');
}

export function lightPaths() {
  const width = HALF * 2;
  const data = new Float32Array(width * ROWS * 4);
  const samples = new Float64Array(8192);
  for (let x = 0; x < width; x++) {
    const { end, last } = trace(impactAt(x), samples);
    const peak = samples[last];
    let j = 1;
    for (let y = 0; y < ROWS; y++) {
      const t = y / (ROWS - 1);
      const i = Math.min(Math.floor(t * end), last - 1);
      const f = (t * end - i) / (Math.min(i + 1, end) - i);
      // Inverse lookup clusters samples near the tangent, where dφ/dw diverges.
      const target = peak * t * (2 - t);
      while (j < last && samples[j] < target) j++;
      const a = (target - samples[j - 1]) / (samples[j] - samples[j - 1]);
      const offset = (y * width + x) * 4;
      data[offset] = samples[i] + (samples[i + 1] - samples[i]) * f;
      data[offset + 1] = (j - 1 + (Math.min(j, end) - j + 1) * a) * STEP;
      data[offset + 2] = end * STEP;
      data[offset + 3] = peak;
    }
  }
  const texture = new DataTexture(data, width, ROWS, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
}
