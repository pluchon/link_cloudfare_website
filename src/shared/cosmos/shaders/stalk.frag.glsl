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
  float sweepPhase = fract((ang - uTime * 0.15) / 6.2831853);
  float sweep = pow(1.0 - sweepPhase, 10.0);
  float waveR = fract(uTime * 0.072) * 162.0;
  float wave = exp(-pow((r - waveR) / 9.0, 2.0));

  float grad = mix(0.2 + 0.65 * (sweep + wave), 0.95, vTop);
  float a = uBaseAlpha * grad * uOpacity;
  vec3 col = mix(vec3(0.52, 0.82, 1.0), vColor, 0.45 + 0.55 * vTop);
  gl_FragColor = vec4(col * mix(0.55, 1.0, a), a);
}
