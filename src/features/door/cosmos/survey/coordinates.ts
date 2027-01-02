// DR17 cone, +Y north, -Z towards RA 185°, +X increasing RA. Units are h⁻¹ Mpc.
export function decodeSurvey(bytes: ArrayBuffer, count: number) {
  if (bytes.byteLength !== count * 6) throw new Error('Unexpected SDSS point count');
  const view = new DataView(bytes);
  const points = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const ra = ((view.getUint16(i * 6, true) / 65535 - 0.5) * 70 * Math.PI) / 180;
    const dec = (((view.getUint16(i * 6 + 2, true) / 65535) * 12 - 4) * Math.PI) / 180;
    const radius = 150 + (view.getUint16(i * 6 + 4, true) / 65535) * 150;
    const plane = radius * Math.cos(dec);
    points[3 * i] = plane * Math.sin(ra);
    points[3 * i + 1] = radius * Math.sin(dec);
    points[3 * i + 2] = -plane * Math.cos(ra);
  }
  return points;
}

// 观测点与局部密度主轴都使用同一个刚性变换和等比缩放。
function toMap(points: Float32Array) {
  const cx = Math.cos(0.26),
    sx = Math.sin(0.26);
  const cy = Math.cos(0.17),
    sy = Math.sin(0.17);
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i] + 4,
      y = points[i + 1] - 12,
      z = points[i + 2] + 223;
    const depth = y * sx + z * cx;
    points[i] = 1.42 * (x * cy + depth * sy);
    points[i + 1] = 1.42 * (y * cx - z * sx);
    points[i + 2] = 1.42 * (depth * cy - x * sy);
  }
}

export function surveyLayer(bytes: ArrayBuffer, count: number, overview: boolean) {
  if (bytes.byteLength !== count * (overview ? 13 : 7))
    throw new Error('Unexpected SDSS layer size');
  const points = decodeSurvey(bytes.slice(0, count * 6), count);
  const density = new Uint8Array(bytes, count * 6, count);
  const segments: number[] = [];
  if (overview) {
    const offsets = new Int8Array(bytes, count * 7);
    for (let i = 0; i < offsets.length; i += 6) {
      if (
        offsets[i] === offsets[i + 3] &&
        offsets[i + 1] === offsets[i + 4] &&
        offsets[i + 2] === offsets[i + 5]
      )
        continue;
      for (let j = 0; j < 6; j++) segments.push(points[i / 2 + (j % 3)] + offsets[i + j] / 10);
    }
  }
  const ridges = Float32Array.from(segments);
  toMap(points);
  toMap(ridges);
  return { points, density, ridges };
}
