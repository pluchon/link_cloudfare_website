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
