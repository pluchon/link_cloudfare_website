attribute vec3 aColor;
attribute float aSize;
attribute float aFlare;
attribute float aSeed;

uniform float uOpacity;
uniform float uPixelRatio;
uniform float uTime;
uniform float uDustMaxPx;

varying vec3 vColor;
varying float vAlpha;
varying float vFlare;
varying float vSeed;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 6.0);
  float px = aSize * uPixelRatio * (260.0 / dist);

  // aFlare < -0.5 表示三维星际尘埃微团 / 遥远星系雾团：柔边、低透明、近距提前淡出防贴脸
  bool isDust = aFlare < -0.5;
  gl_PointSize = isDust ? clamp(px, 2.2, uDustMaxPx * uPixelRatio) : clamp(px, 1.35, 28.0);

  float shimmer = isDust ? 1.0 : (0.86 + 0.14 * sin(uTime * 1.2 + aSeed * 62.83));
  float fadeNear = isDust ? smoothstep(10.0, 32.0, dist) : smoothstep(2.5, 10.0, dist);
  vColor = aColor;
  vAlpha = uOpacity * shimmer * fadeNear;
  vFlare = aFlare;
  vSeed = aSeed;
}
