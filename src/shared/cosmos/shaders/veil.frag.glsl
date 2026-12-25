precision highp float;
uniform float uTime;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vWarm;
varying vec3 vCool;
varying float vSeed;
varying float vGain;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 43.27);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 2; i++) {
    v += a * noise2(p);
    p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.15 + 4.3;
    a *= 0.45;
  }
  return v;
}

void main() {
  if (uOpacity <= 0.004) discard;
  // 长条形星云薄纱局部坐标（x 沿纤维流延伸，y 为横截面）
  vec2 p = vUv * 2.0;
  float edgeX = (1.0 - smoothstep(0.18, 1.0, abs(p.x)));
  float edgeY = (1.0 - smoothstep(0.14, 1.0, abs(p.y)));
  float mask = edgeX * edgeY;
  if (mask <= 0.002) discard;

  // 域扭曲做出轻盈丝缕与电离激波前缘（2 倍频兼顾丝感与移动端填充率性能）
  float flow = uTime * 0.012;
  vec2 q = vec2(p.x * 2.4 + vSeed * 11.3 + flow, p.y * 1.9 - vSeed * 7.1);
  float n1 = fbm2(q);
  float n2 = fbm2(q * 1.9 + vec2(n1 * 1.85, -n1 * 1.4));
  float ridge = pow(max(1.0 - abs(n2 - 0.48) * 3.1, 0.0), 1.9);
  float mist = smoothstep(0.24, 0.82, n1) * 0.46;

  // 纵深方向一条略微交错的电离暖红/冷青激波分层
  float sep = clamp(0.5 + (p.y + (n1 - 0.5) * 0.9) * 0.85, 0.0, 1.0);
  vec3 ribbonCol = mix(vWarm, vCool, sep);
  float density = (ridge * 0.82 + mist) * mask * vGain;

  float a = clamp(density * uOpacity, 0.0, 0.55);
  gl_FragColor = vec4(ribbonCol * mix(0.42, 1.0, a), a);
}
