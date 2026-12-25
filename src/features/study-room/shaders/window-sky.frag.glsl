uniform float uHour;

varying vec2 vUv;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec3 hash23(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

float starLayer(vec2 uv, float scale, float density) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  vec3 rnd = hash23(id);
  if (rnd.z > density) return 0.0;

  vec2 offset = (rnd.xy - 0.5) * 0.65;
  float d = length(gv - offset);
  float size = mix(0.030, 0.074, fract(rnd.z * 37.0));
  return smoothstep(size, 0.0, d) * mix(0.50, 1.25, fract(rnd.x * 19.0));
}

// 4-keyframe sky palette (linear RGB) wrapping 24h:
// dawn (6.5), noon (12.5), dusk (17.5), night (22.5)
void getSkyGradient(float hour, out vec3 horizon, out vec3 zenith) {
  float h = mod(hour, 24.0);

  vec3 dawnH = vec3(0.95, 0.54, 0.36);
  vec3 dawnZ = vec3(0.18, 0.36, 0.68);

  vec3 noonH = vec3(0.58, 0.80, 0.96);
  vec3 noonZ = vec3(0.13, 0.40, 0.80);

  vec3 duskH = vec3(0.92, 0.36, 0.20);
  vec3 duskZ = vec3(0.11, 0.12, 0.30);

  vec3 nightH = vec3(0.014, 0.022, 0.058);
  vec3 nightZ = vec3(0.004, 0.008, 0.024);

  if (h >= 6.5 && h < 12.5) {
    float t = smoothstep(6.5, 12.5, h);
    horizon = mix(dawnH, noonH, t);
    zenith = mix(dawnZ, noonZ, t);
  } else if (h >= 12.5 && h < 17.5) {
    float t = smoothstep(12.5, 17.5, h);
    horizon = mix(noonH, duskH, t);
    zenith = mix(noonZ, duskZ, t);
  } else if (h >= 17.5 && h < 22.5) {
    float t = smoothstep(17.5, 22.5, h);
    horizon = mix(duskH, nightH, t);
    zenith = mix(duskZ, nightZ, t);
  } else {
    float elapsed = h >= 22.5 ? (h - 22.5) : (h + 1.5);
    float t = smoothstep(0.0, 8.0, elapsed);
    horizon = mix(nightH, dawnH, t);
    zenith = mix(nightZ, dawnZ, t);
  }
}

void main() {
  vec3 horizon;
  vec3 zenith;
  getSkyGradient(uHour, horizon, zenith);

  float y = clamp(vUv.y, 0.0, 1.0);
  vec3 sky = mix(horizon, zenith, pow(y, 0.82));

  float h = mod(uHour, 24.0);
  float nightFade = 0.0;
  if (h >= 17.8) {
    nightFade = smoothstep(17.8, 20.2, h);
  } else if (h < 6.4) {
    nightFade = 1.0 - smoothstep(4.6, 6.4, h);
  }

  if (nightFade > 0.001) {
    float band = exp(-pow((vUv.x * 0.7 + vUv.y * 0.65 - 0.72) * 3.2, 2.0));
    sky += vec3(0.009, 0.015, 0.036) * band * nightFade;

    vec2 p = vec2(vUv.x * 0.78, vUv.y);
    float s1 = starLayer(p + vec2(0.19, 0.31), 34.0, 0.16);
    float s2 = starLayer(p + vec2(0.67, 0.53), 76.0, 0.12);
    float s3 = starLayer(p + vec2(0.41, 0.87), 18.0, 0.06);
    vec3 starRnd = hash23(floor(p * 34.0));
    vec3 starTint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.92, 0.78), starRnd.x);
    sky += starTint * (s1 * 1.05 + s2 * 0.58 + s3 * 1.35) * nightFade;
  }

  // Soft interior edge vignette where glass meets stone arch
  float edgeX = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.94, 1.0, vUv.x));
  float edgeY = smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.94, 1.0, vUv.y));
  sky *= mix(0.88, 1.0, edgeX * edgeY);

  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
