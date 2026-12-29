precision highp float;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vWarm;
varying vec3 vCool;
varying float vSeed;
varying float vGain;
varying float vNearFade;
varying vec3 vObjPos;
varying vec3 vCamFwdObj;
varying float vRadiusObj;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i);
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

void main() {
  float effOpacity = uOpacity * vNearFade;
  if (effOpacity <= 0.004) discard;

  // 平滑球体包络：只作无缝融合权重，不画硬球壳、不给球心加死板保底亮斑
  vec2 p = vUv * 2.0;
  float r2 = dot(p, p);
  if (r2 >= 1.0) discard;

  float zSurf = sqrt(max(1.0 - r2, 0.0));
  float falloff = pow(max(1.0 - r2, 0.0), 1.9);
  if (falloff <= 0.004) discard;

  // 共享连续的星图 3D 世界空间星云尘埃场（多尺度絮状结构 + 暗尘间隙，彻底消除单球颗粒感）
  vec3 samplePos = vObjPos + vCamFwdObj * (zSurf * vRadiusObj * 0.28);
  #ifdef LITE
  // 移动端减半 3D 噪声采样（8 次 hash 替代 16 次），以 3D 坐标解析微扰保持静态絮状层次
  float n1 = noise3(samplePos * 0.105);
  float n2 = 0.5 + 0.5 * sin(samplePos.x * 0.21 + n1 * 4.2) * cos(samplePos.z * 0.19 - n1 * 3.6);
  #else
  float n1 = noise3(samplePos * 0.092);
  float n2 = noise3(samplePos * 0.235 + vec3(n1 * 1.45, -n1 * 1.15, n1 * 0.95));
  #endif
  float wisp = smoothstep(0.24, 0.84, n1 * 0.56 + n2 * 0.44);
  float pocket = smoothstep(0.16, 0.72, n2);
  float cloud = wisp * (0.38 + 0.78 * pocket);
  float knots = smoothstep(0.54, 0.94, n2) * smoothstep(0.32, 0.85, n1) * 0.42;

  // 核团偏暖星光色、外围星系际尘埃偏幽蓝/青色
  float seedBias = (fract(vSeed * 0.6180339) - 0.5) * 0.2;
  float colMix = clamp(r2 * 0.55 + (n1 - 0.44) * 0.75 + seedBias, 0.0, 1.0);
  vec3 gasCol = mix(vWarm, vCool, colMix);
  gasCol = mix(gasCol, vec3(1.0, 0.95, 0.9), knots * 0.35);

  float density = (0.06 + 1.05 * cloud + knots) * falloff * vGain;
  float a = clamp(density * effOpacity, 0.0, 0.32);
  gl_FragColor = vec4(gasCol * mix(0.45, 1.0, a), a);
}
