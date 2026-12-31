precision highp float;
uniform float uOpacity;
uniform float uTime;
uniform float uBaseAlpha;
varying float vTop;
varying vec3 vColor;
varying vec2 vXZ;

void main() {
  if (uOpacity <= 0.005) discard;
  float r = length(vXZ);
  float ang = atan(vXZ.y, vXZ.x);
  // 与黄金测角指针臂（0.14 rad/s）及螺线脉冲保持同频呼应
  float behind = fract((uTime * 0.14 - ang) / 6.2831853);
  float sweep = pow(1.0 - behind, 11.0);
  float pulseR = 20.0 * exp(0.30634896 * fract(uTime * 0.082) * 7.4508);
  float wave = exp(-pow((r - pulseR) / 11.0, 2.0));

  // 星尘渐隐光丝垂影：上端贴近星系柔和起笔、中段自然虚化为断续微尘光丝、底端精准收束扎入垂足针尖，告别生硬“牙签杆”
  float topGlow = exp(-(1.0 - vTop) * 6.5) * 0.78;
  float landFocus = exp(-vTop * 22.0) * 0.85;
  float dustPulse = 0.42 + 0.58 * smoothstep(-0.2, 0.7, sin(vTop * 42.0 - uTime * 0.75));
  float midVeil = (0.09 + 0.42 * (sweep + wave)) * dustPulse;

  float grad = topGlow + midVeil + landFocus;
  float a = clamp(uBaseAlpha * grad * uOpacity, 0.0, 1.0);
  if (a <= 0.003) discard;
  vec3 col = mix(vec3(0.54, 0.84, 1.0), vColor, 0.45 + 0.55 * vTop);
  col = mix(col, vec3(1.0, 0.96, 0.88), clamp(landFocus * 0.55 + sweep * 0.25, 0.0, 1.0));
  gl_FragColor = vec4(col * mix(0.62, 1.12, a), a);
}
