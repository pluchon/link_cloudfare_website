precision highp float;
uniform float uOpacity;
uniform float uTime;
varying vec3 vWorld;

void main() {
  if (uOpacity <= 0.002) discard;
  float r = length(vWorld.xz);
  if (r > 168.0 || r < 2.0) discard;

  float ang = atan(vWorld.z, vWorld.x);
  float deg = ang * 57.2957795;
  float fwR = max(fwidth(r), 0.05);
  float fwAng = max(fwidth(deg), 0.03);

  // 柔和极盘底辉：让水平面在 3D 空间中有清晰的纵深切片感，边缘自然融入深空
  float discMask = (1.0 - smoothstep(128.0, 156.0, r)) * smoothstep(2.0, 14.0, r);
  float discSheen = discMask * (0.04 + 0.036 * exp(-r * 0.018));

  // 4 道清晰分层同心环 + 环带微晕（r = 32 / 68 / 108 / 152）
  float r1 = 1.0 - smoothstep(0.0, 1.5, abs(r - 32.0) / fwR);
  float r2 = 1.0 - smoothstep(0.0, 1.5, abs(r - 68.0) / fwR);
  float r3 = 1.0 - smoothstep(0.0, 1.6, abs(r - 108.0) / fwR);
  float r4 = 1.0 - smoothstep(0.0, 1.8, abs(r - 152.0) / fwR);
  float r4Inner = 1.0 - smoothstep(0.0, 1.4, abs(r - 148.5) / fwR);

  float dash2 = smoothstep(0.18, 0.32, abs(sin(ang * 12.0 + 0.35)));
  float dash3 = smoothstep(0.12, 0.25, abs(sin(ang * 18.0 - 0.2)));
  float ringGlow =
    exp(-abs(r - 32.0) * 0.55) * 0.08 +
    exp(-abs(r - 68.0) * 0.52) * 0.08 +
    exp(-abs(r - 108.0) * 0.48) * 0.1 +
    exp(-abs(r - 152.0) * 0.42) * 0.15;

  float rings = r1 * 0.36 + r2 * dash2 * 0.34 + r3 * dash3 * 0.4 + r4 * 0.62 + r4Inner * 0.24;

  // 外环精细罗盘游标刻度（5° 细刻 / 15° 中刻 / 90° 主准星短标）
  float notch5 = 1.0 - smoothstep(0.0, 1.15, abs(fract(deg / 5.0 - 0.5) - 0.5) * 5.0 / fwAng);
  float notch15 = 1.0 - smoothstep(0.0, 1.25, abs(fract(deg / 15.0 - 0.5) - 0.5) * 15.0 / fwAng);
  float notch90 = 1.0 - smoothstep(0.0, 1.35, abs(fract(deg / 90.0 - 0.5) - 0.5) * 90.0 / fwAng);
  float band5 = smoothstep(149.0, 149.8, r) * (1.0 - smoothstep(151.6, 152.2, r));
  float band15 = smoothstep(147.0, 148.0, r) * (1.0 - smoothstep(155.2, 156.0, r));
  float band90 = smoothstep(138.0, 139.0, r) * (1.0 - smoothstep(157.5, 158.5, r));
  float ticks = notch5 * band5 * 0.26 + notch15 * band15 * 0.42 + notch90 * band90 * 0.58;

  float innerCross = notch90 * smoothstep(6.0, 7.5, r) * (1.0 - smoothstep(16.0, 18.0, r)) * 0.3;

  // 舒缓脉冲扫描弧与径向引力波环
  float sweepPhase = fract((ang - uTime * 0.15) / 6.2831853);
  float sweepSector = pow(1.0 - sweepPhase, 10.0);
  float sweepRingWash = sweepSector * discMask * 0.08;
  float waveR = fract(uTime * 0.072) * 162.0;
  float waveMask = smoothstep(4.0, 18.0, waveR) * (1.0 - smoothstep(132.0, 160.0, waveR));
  float waveBand = exp(-pow((r - waveR) / 1.4, 2.0)) * waveMask;

  float baseLine = rings + ticks + innerCross;
  float scanGlow = baseLine * (sweepSector * 0.65 + exp(-pow((r - waveR) / 9.0, 2.0)) * waveMask * 0.5);

  vec3 deepNavy = vec3(0.16, 0.38, 0.78);
  vec3 rimBlue = vec3(0.36, 0.66, 0.98);
  vec3 softCyan = vec3(0.56, 0.90, 1.0);
  vec3 col =
    deepNavy * (discSheen + ringGlow) +
    rimBlue * baseLine +
    softCyan * (scanGlow + sweepRingWash + waveBand * 0.16);

  float alpha = clamp((discSheen + ringGlow + baseLine * 0.82 + scanGlow + sweepRingWash + waveBand * 0.16) * uOpacity * 0.74, 0.0, 0.62);
  gl_FragColor = vec4(col, alpha);
}
