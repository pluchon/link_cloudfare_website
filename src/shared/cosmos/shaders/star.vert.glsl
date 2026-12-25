attribute vec3 aColor;
attribute float aSize;
attribute float aFlare;
attribute float aSeed;

uniform float uOpacity;
uniform float uPixelRatio;
uniform float uTime;

varying vec3 vColor;
varying float vAlpha;
varying float vFlare;
varying float vSeed;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 6.0);
  float px = aSize * uPixelRatio * (260.0 / dist);
  gl_PointSize = clamp(px, 1.3, 30.0);

  float shimmer = 0.86 + 0.14 * sin(uTime * 1.2 + aSeed * 62.83);
  float fadeNear = smoothstep(2.5, 10.0, dist);
  vColor = aColor;
  vAlpha = uOpacity * shimmer * fadeNear;
  vFlare = aFlare;
  vSeed = aSeed;
}
