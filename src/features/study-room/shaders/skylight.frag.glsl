uniform float uHour;
uniform vec2 uScopePan;
uniform float uScopeActive;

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

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * valueNoise(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

vec3 pinpointStars(vec2 uv, float scale, float density, float minB, float maxB) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  vec3 rnd = hash23(id);
  if (rnd.z > density) return vec3(0.0);

  vec2 offset = (rnd.xy - 0.5) * 0.72;
  float d = length(gv - offset);
  float radius = mix(0.012, 0.028, fract(rnd.z * 53.7));
  float core = exp(-(d * d) / max(radius * radius, 1e-6));
  float lum = mix(minB, maxB, pow(fract(rnd.x * 29.1), 2.2));
  vec3 tint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.90, 0.76), rnd.y);
  if (rnd.x > 0.84) tint = vec3(1.0, 0.84, 0.88);
  return tint * core * lum;
}

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

float constelLine(vec2 p, vec2 a, vec2 b) {
  float d = segDist(p, a, b);
  float line = (1.0 - smoothstep(0.0003, 0.0018, d));
  float endFade = smoothstep(0.004, 0.014, length(p - a)) * smoothstep(0.004, 0.014, length(p - b));
  return line * endFade * 0.16;
}

vec3 beaconStar(vec2 p, vec2 c, float r, vec3 tint) {
  vec2 d = p - c;
  float dist = length(d);
  float core = smoothstep(r, r * 0.14, dist);
  float halo = exp(-dist / (r * 2.2)) * 0.22;
  return tint * (core * 0.95 + halo);
}

void main() {
  float h = mod(uHour, 24.0);

  vec3 dawnZenith = vec3(0.18, 0.36, 0.68);
  vec3 noonZenith = vec3(0.13, 0.40, 0.80);
  vec3 duskZenith = vec3(0.11, 0.12, 0.30);
  vec3 nightZenith = vec3(0.002, 0.004, 0.012);

  vec3 zenith;
  if (h >= 6.5 && h < 12.5) {
    zenith = mix(dawnZenith, noonZenith, smoothstep(6.5, 12.5, h));
  } else if (h >= 12.5 && h < 17.5) {
    zenith = mix(noonZenith, duskZenith, smoothstep(12.5, 17.5, h));
  } else if (h >= 17.5 && h < 22.5) {
    zenith = mix(duskZenith, nightZenith, smoothstep(17.5, 22.5, h));
  } else {
    float elapsed = h >= 22.5 ? (h - 22.5) : (h + 1.5);
    zenith = mix(nightZenith, dawnZenith, smoothstep(0.0, 8.0, elapsed));
  }

  // 3D world-space ray direction projected onto celestial sky plane (eliminates flat close-up magnification)
  vec3 ray = normalize(vWorldPos - cameraPosition);
  vec2 skyDir = vec2(ray.z / max(ray.x, 0.18), ray.y / max(ray.x, 0.18));
  vec2 skyField = skyDir * 0.88 + uScopePan * 1.45;

  float radial = length(vUv - vec2(0.5));
  vec3 sky = mix(zenith * 0.90, zenith * 1.15, smoothstep(0.0, 0.72, radial));

  float nightFade = 0.0;
  if (h >= 17.8) {
    nightFade = smoothstep(17.8, 20.2, h);
  } else if (h < 6.4) {
    nightFade = 1.0 - smoothstep(4.6, 6.4, h);
  }

  if (nightFade > 0.001) {
    // Deep-space Milky Way galactic band + cosmic dust lanes (inspired by Image 5)
    float diag = skyField.x * 0.72 + skyField.y * 0.69;
    float bandMask = exp(-pow((diag - 0.08) * 2.1, 2.0));
    float coreBand = exp(-pow((diag - 0.06) * 4.4, 2.0));

    float n1 = fbm(skyField * 2.4 + vec2(3.1, 1.7));
    float n2 = fbm(skyField * 5.2 - vec2(1.4, 2.8) + n1 * 0.55);
    float dustLane = smoothstep(0.36, 0.68, fbm(skyField * 3.8 + vec2(7.3, 4.1)));

    vec3 outerNebula = vec3(0.018, 0.036, 0.088) * n1 * bandMask;
    vec3 warmCore = vec3(0.085, 0.058, 0.034) * n2 * coreBand;
    vec3 mwGlow = (outerNebula + warmCore) * (1.0 - dustLane * 0.52);
    sky += mwGlow * nightFade;

    // Subtle distant comet / deep-sky wisp in upper-right pannable field
    vec2 cometC = vec2(0.26, 0.18);
    vec2 cd = skyField - cometC;
    float tail = exp(-length(cd * vec2(1.4, 5.2)) * 9.0) * smoothstep(-0.18, 0.04, cd.x);
    sky += vec3(0.045, 0.082, 0.145) * tail * nightFade;

    // Multi-scale sharp pinpoint starfield (no oversized blurry white blobs)
    vec3 stars = vec3(0.0);
    stars += pinpointStars(skyField + vec2(0.11, 0.23), 38.0, 0.14, 0.28, 0.85);
    stars += pinpointStars(skyField + vec2(0.67, 0.41), 82.0, 0.15, 0.18, 0.58);
    stars += pinpointStars(skyField + vec2(0.39, 0.83), 155.0, 0.16, 0.10, 0.34);
    sky += stars * nightFade;

    // Delicate, subtle constellations only revealed softly inside telescope eyepiece
    float scopeMask = clamp(uScopeActive, 0.0, 1.0);
    if (scopeMask > 0.01) {
      vec3 lineGold = vec3(0.76, 0.68, 0.52);
      vec3 starGold = vec3(1.0, 0.90, 0.70);
      vec3 starBlue = vec3(0.74, 0.86, 1.0);
      vec3 starPure = vec3(0.95, 0.96, 1.0);

      float lines = 0.0;
      vec3 cStars = vec3(0.0);

      // Big Dipper (centered nicely in skyField)
      vec2 bd0 = vec2(-0.16, 0.14);
      vec2 bd1 = vec2(-0.15, 0.07);
      vec2 bd2 = vec2(-0.07, 0.06);
      vec2 bd3 = vec2(-0.06, 0.13);
      vec2 bd4 = vec2(0.02, 0.15);
      vec2 bd5 = vec2(0.09, 0.18);
      vec2 bd6 = vec2(0.16, 0.15);
      lines += constelLine(skyField, bd0, bd1) + constelLine(skyField, bd1, bd2)
             + constelLine(skyField, bd2, bd3) + constelLine(skyField, bd3, bd0)
             + constelLine(skyField, bd3, bd4) + constelLine(skyField, bd4, bd5)
             + constelLine(skyField, bd5, bd6);
      cStars += beaconStar(skyField, bd0, 0.0055, starGold)
              + beaconStar(skyField, bd1, 0.0046, starPure)
              + beaconStar(skyField, bd2, 0.0044, starBlue)
              + beaconStar(skyField, bd3, 0.0040, starPure)
              + beaconStar(skyField, bd4, 0.0050, starPure)
              + beaconStar(skyField, bd5, 0.0046, starBlue)
              + beaconStar(skyField, bd6, 0.0052, starBlue);

      // Cassiopeia (lower-left pannable field)
      vec2 ca0 = vec2(-0.34, -0.06);
      vec2 ca1 = vec2(-0.29, -0.12);
      vec2 ca2 = vec2(-0.24, -0.07);
      vec2 ca3 = vec2(-0.19, -0.13);
      vec2 ca4 = vec2(-0.14, -0.08);
      lines += constelLine(skyField, ca0, ca1) + constelLine(skyField, ca1, ca2)
             + constelLine(skyField, ca2, ca3) + constelLine(skyField, ca3, ca4);
      cStars += beaconStar(skyField, ca0, 0.0046, starGold)
              + beaconStar(skyField, ca1, 0.0050, starBlue)
              + beaconStar(skyField, ca2, 0.0044, starPure)
              + beaconStar(skyField, ca3, 0.0048, starGold)
              + beaconStar(skyField, ca4, 0.0044, starPure);

      // Lyra (upper-right pannable field)
      vec2 ly0 = vec2(0.28, -0.04);
      vec2 ly1 = vec2(0.32, -0.10);
      vec2 ly2 = vec2(0.37, -0.12);
      vec2 ly3 = vec2(0.34, -0.17);
      vec2 ly4 = vec2(0.29, -0.14);
      lines += constelLine(skyField, ly0, ly1) + constelLine(skyField, ly1, ly2)
             + constelLine(skyField, ly2, ly3) + constelLine(skyField, ly3, ly4)
             + constelLine(skyField, ly4, ly1);
      cStars += beaconStar(skyField, ly0, 0.0058, starBlue)
              + beaconStar(skyField, ly1, 0.0042, starPure)
              + beaconStar(skyField, ly2, 0.0042, starGold)
              + beaconStar(skyField, ly3, 0.0040, starPure)
              + beaconStar(skyField, ly4, 0.0042, starBlue);

      sky += (lineGold * lines + cStars * 0.65) * scopeMask * nightFade;
    }
  }

  float edge = smoothstep(0.0, 0.04, vUv.x) * (1.0 - smoothstep(0.96, 1.0, vUv.x))
             * smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.96, 1.0, vUv.y));
  sky *= mix(0.86, 1.0, edge);

  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
