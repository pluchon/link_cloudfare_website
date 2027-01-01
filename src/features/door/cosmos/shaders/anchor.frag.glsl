precision highp float;
uniform float uOpacity;
uniform float uTime;

varying vec2 vUv;
varying vec3 vColor;
varying float vMain;
varying float vAzimuth;

// 精准 1px 抗锯齿发丝线（基于无折点线性梯度，绝不糊成宽带）
float crispLine(float dPx, float halfPx) {
  return 1.0 - smoothstep(max(halfPx - 0.32, 0.0), halfPx + 0.52, dPx);
}

void main() {
  if (uOpacity <= 0.004) discard;
  // 本地坐标 p ∈ [-1, 1]²：+x 严格朝向中心基地 [0, 0, 0]，±y 为轨道切向
  vec2 p = vUv * 2.0;
  if (abs(p.x) > 1.0 || abs(p.y) > 1.0) discard;

  // 在无任何 abs/分支前一次求出精确 2x2 屏幕雅可比，消除斜视拉扁与远距糊团
  vec2 gx = vec2(dFdx(p.x), dFdy(p.x));
  vec2 gy = vec2(dFdx(p.y), dFdy(p.y));
  float gX = max(length(gx), 1e-4);
  float gY = max(length(gy), 1e-4);

  float det = gx.x * gy.y - gx.y * gy.x;
  float safeDet = det >= 0.0 ? max(det, 1e-6) : min(det, -1e-6);
  vec2 screenPx = vec2(gy.y * p.x - gx.y * p.y, -gy.x * p.x + gx.x * p.y) / safeDet;
  float dCenterPx = length(screenPx);

  // 垂足在屏幕上的最小半跨像素数：极远/极窄屏压扁时平滑淡收外围卡钳，防止像素挤成糊团
  float minHalfSpanPx = 1.0 / max(gX, gY);
  float bracketLod = smoothstep(3.2, 8.2, minHalfSpanPx);

  // 与黄金测角指针臂（0.14 rad/s）同步微亮呼应
  float sweepAng = uTime * 0.14;
  float behind = fract((sweepAng - vAzimuth) / 6.2831853);
  float sweepBoost = pow(1.0 - behind, 16.0);

  // 1. 光学定心针尖光点：恒定真实屏幕像素半径，极紧光晕，远近皆如针尖清透
  float pin =
    vMain > 0.5
      ? 1.0 - smoothstep(0.45, 1.35, dCenterPx)
      : 1.0 - smoothstep(0.35, 1.15, dCenterPx);
  float pinGlint = exp(-dCenterPx * dCenterPx * 0.28) * (vMain > 0.5 ? 0.2 : 0.11);

  float geom = 0.0;
  float needleHi = 0.0;

  if (vMain > 0.5) {
    // 2. 核心枢纽专属「星盘双翼卡尺垂足」：更宽负空间，零封闭圆、零糊斑角点
    // ① 切向两侧对称开放式 1px 折角卡钳（顶点 (0, ±0.76)，翼端 (±0.38, ±0.52)）
    float sx = p.x >= 0.0 ? 1.0 : -1.0;
    float sy = p.y >= 0.0 ? 1.0 : -1.0;
    float ax = sx * p.x;
    float ay = sy * p.y;
    float chevEq = 0.24 * ax + 0.38 * ay - 0.2888; // 0.38 * 0.76 = 0.2888
    float gChev = max(length((0.24 * sx) * gx + (0.38 * sy) * gy), 1e-4);
    float dChevPx = abs(chevEq) / gChev;
    float chevSeg = (1.0 - smoothstep(-0.45, 0.55, (ax - 0.38) / gX)) * step(0.24, ay);
    float chevrons = crispLine(dChevPx, 0.54) * chevSeg;

    // ② 指向基地原点 (+x) 的细长收尖测向针（x = 0.42 .. 0.96）
    float dAxisPx = abs(p.y) / gY;
    float fwdMask =
      smoothstep(-0.45, 0.55, (p.x - 0.42) / gX) *
      (1.0 - smoothstep(-0.45, 0.55, (p.x - 0.96) / gX));
    float fwdT = clamp((p.x - 0.42) / 0.54, 0.0, 1.0);
    float fwdNeedle = crispLine(dAxisPx, mix(0.56, 0.22, fwdT)) * fwdMask * (1.0 - fwdT * 0.22);

    // ③ 背向基地 (-x) 的极简平衡尾刻（x = -0.42 .. -0.66）
    float tailMask =
      smoothstep(-0.45, 0.55, (-p.x - 0.42) / gX) *
      (1.0 - smoothstep(-0.45, 0.55, (-p.x - 0.66) / gX));
    float tailTick = crispLine(dAxisPx, 0.48) * tailMask * 0.66;

    geom = max(chevrons * 0.9, max(fwdNeedle * 0.86, tailTick)) * mix(0.22, 1.0, bracketLod);
    needleHi = fwdNeedle * (1.0 - fwdT * 0.5) * 0.32 * bracketLod;
  } else {
    // 3. 背景地标垂足：仅留中心锐点 + 极淡对称短径向微刻（— · —），远看绝不杂乱
    float dAxisPx = abs(p.y) / gY;
    float ax = abs(p.x);
    float tickMask =
      smoothstep(-0.45, 0.55, (ax - 0.4) / gX) *
      (1.0 - smoothstep(-0.45, 0.55, (ax - 0.78) / gX));
    geom = crispLine(dAxisPx, 0.46) * tickMask * 0.5 * bracketLod;
  }

  float boost = 1.0 + sweepBoost * 0.52;
  float lum = pin * 1.1 + pinGlint + geom * boost;
  vec3 warmWhite = vec3(1.0, 0.97, 0.9);
  vec3 tint = mix(vColor, warmWhite, clamp(pin * 0.78 + needleHi + sweepBoost * 0.25, 0.0, 1.0));
  float alpha = clamp(lum * uOpacity * (vMain > 0.5 ? 0.94 : 0.54), 0.0, 1.0);
  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(tint * mix(0.84, 1.14, clamp(pin + sweepBoost * 0.28, 0.0, 1.0)), alpha);
}
