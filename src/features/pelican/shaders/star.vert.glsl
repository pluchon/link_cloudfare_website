attribute float aPhase;
attribute float aSize;
uniform float uTime;
uniform float uOpacity;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  float twinkle = 0.68 + 0.32 * sin(uTime * (1.4 + fract(aPhase * 3.7) * 1.8) + aPhase * 6.28318);
  vAlpha = uOpacity * twinkle;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * (0.85 + 0.22 * twinkle);
}
