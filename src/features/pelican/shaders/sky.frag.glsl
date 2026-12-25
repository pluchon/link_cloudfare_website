uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uLow;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uSunSize;
uniform float uAurora;
uniform float uStars;
uniform float uTime;
varying vec3 vDir;

// Sine-free hashes stay crisp and artifact-free on mobile GPUs (no mediump sin() banding)
float skyHash(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float skyHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float skyNoise(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(skyHash(i), skyHash(i + 1.0), f * f * (3.0 - 2.0 * f));
}
float skyNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(skyHash2(i), skyHash2(i + vec2(1.0, 0.0)), u.x),
    mix(skyHash2(i + vec2(0.0, 1.0)), skyHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float skyFbm(float x) {
  return skyNoise(x) * 0.5 + skyNoise(x * 2.1 + 3.1) * 0.3 + skyNoise(x * 4.3 + 7.7) * 0.2;
}
float cloudFbm4(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * skyNoise2(p);
    p = rot * p * 2.04 + vec2(1.7, 3.1);
    a *= 0.49;
  }
  return v;
}
float cumulusDensity(vec2 p, float t) {
  vec2 drift = p + vec2(t * 0.011, t * 0.0045);
  float warp = cloudFbm4(drift * 0.58 + vec2(3.1, -2.4));
  float base = cloudFbm4(drift * 0.92 + vec2(warp * 0.72, -warp * 0.48));
  float detail = skyNoise2(drift * 3.1 - vec2(t * 0.018, 0.0));
  return smoothstep(0.46, 0.79, base * 0.86 + detail * 0.14);
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  float hPos = max(h, 0.0);

  // Smooth Rayleigh zenith-to-horizon airmass gradient
  float midMix = smoothstep(0.0, 0.34, hPos);
  float topMix = smoothstep(0.18, 0.88, pow(hPos, 0.78));
  vec3 color = mix(uLow, uMid, midMix);
  color = mix(color, uTop, topMix);

  // Mie forward scattering & luminous horizon aerial mist band
  float cosTheta = clamp(dot(dir, uSunDir), -1.0, 1.0);
  float dayFactor = 1.0 - uStars * 0.82;
  float lowSunBoost = 1.0 - smoothstep(0.08, 0.62, max(uSunDir.y, 0.0));
  float horizonBand = exp(-hPos * 8.5);
  float sunAzimuth = pow(max(cosTheta, 0.0), 2.5);

  // Warm sunward horizon scatter vs cool anti-solar mist
  vec3 horizonGlow = mix(uLow, uSun, 0.28 + 0.24 * lowSunBoost);
  color = mix(color, horizonGlow, horizonBand * (0.24 + 0.24 * sunAzimuth) * dayFactor);

  // Soft Mie solar glow (gentle atmospheric veil that never washes out the horizon)
  float mieBroad = pow(max(cosTheta, 0.0), 5.0) * (0.08 + 0.12 * lowSunBoost) * dayFactor;
  float mieTight = pow(max(cosTheta, 0.0), 34.0) * (0.14 + 0.12 * lowSunBoost) * (1.0 - uStars * 0.6);
  color += uSun * (mieBroad + mieTight) * smoothstep(-0.06, 0.12, h);

  // Layered high-altitude atmospheric clouds (volumetric-feel cumulus deck + delicate cirrus wisps)
  if (hPos > 0.04) {
    float horizonFade = smoothstep(0.08, 0.30, hPos) * (1.0 - smoothstep(0.84, 0.99, hPos));
    float nightDim = 0.20 + 0.80 * dayFactor;

    // Upper-troposphere silky cirrus streaks (gentle dome projection avoids low-angle flat streaks)
    vec2 cirrusUv = (dir.xz / (hPos + 0.34)) * 0.56 + vec2(uTime * 0.0042, uTime * 0.0016);
    float cWarp = cloudFbm4(cirrusUv * 0.72 + vec2(2.3, -1.7));
    float cField = cloudFbm4(cirrusUv * vec2(1.38, 0.68) + vec2(cWarp * 0.72, -cWarp * 0.34));
    float cirrusMask = smoothstep(0.54, 0.84, cField) * smoothstep(0.08, 0.28, hPos) * (1.0 - smoothstep(0.72, 0.96, hPos));
    vec3 cirrusCol = mix(mix(uMid, vec3(1.0), 0.62), uSun * 1.08, 0.22 + 0.52 * pow(max(cosTheta, 0.0), 3.0)) * nightDim;
    color = mix(color, cirrusCol, cirrusMask * (0.26 + 0.12 * lowSunBoost) * nightDim);

    // Mid-high altitude sunlit cumulus deck with directional sun-march self-shadowing
    vec2 cumUv = (dir.xz / (hPos + 0.25)) * 0.44;
    float d0 = cumulusDensity(cumUv, uTime);
    if (d0 > 0.005) {
      vec2 sunProj = normalize(uSunDir.xz + vec2(0.0001)) * 0.16;
      float dSun = cumulusDensity(cumUv + sunProj, uTime);
      float lightTrans = clamp(1.0 - max(dSun - d0 * 0.35, 0.0) * 1.15, 0.15, 1.0);
      float silverLining = pow(max(cosTheta, 0.0), 5.0) * (1.0 - d0 * 0.55) * dayFactor;

      vec3 cloudShadow = mix(uMid * 0.78 + uLow * 0.22, uTop * 0.68 + uMid * 0.32, 0.36) * (0.42 + 0.58 * dayFactor);
      vec3 cloudLit = mix(vec3(0.99, 0.985, 0.97), uSun * 1.04, 0.24 + 0.48 * lowSunBoost) * nightDim;
      vec3 cumCol = mix(cloudShadow, cloudLit, smoothstep(0.18, 0.94, lightTrans));
      cumCol += uSun * silverLining * (0.34 + 0.28 * lowSunBoost);

      // Distance aerial perspective blends distant cloud bases softly into the horizon
      float aerial = smoothstep(0.08, 0.36, hPos);
      cumCol = mix(uLow, cumCol, 0.35 + 0.65 * aerial);
      float cumAlpha = d0 * horizonFade * (0.50 + 0.22 * dayFactor);
      color = mix(color, cumCol, clamp(cumAlpha, 0.0, 0.74));
    }
  }

  // Physically monotonic radiant solar/lunar disc + concentric corona (brightest at core, never dark-cored)
  float angle = acos(cosTheta);
  float aboveHorizon = smoothstep(-0.025, 0.025, h);
  float sunRadius = max(0.012, uSunSize * 0.54);
  float disc = (1.0 - smoothstep(sunRadius * 0.76, sunRadius * 1.08, angle)) * aboveHorizon;
  float corona = exp(-(angle * angle) / max(0.00008, sunRadius * sunRadius * 5.2)) * 0.32 * aboveHorizon;
  float aureole = exp(-angle / max(0.006, sunRadius * 3.4)) * (0.16 + 0.10 * lowSunBoost) * (1.0 - uStars * 0.55) * aboveHorizon;
  vec3 coreTint = mix(uSun, vec3(1.0, 0.99, 0.95), 0.74);
  color += uSun * (aureole + corona) + coreTint * disc * (0.92 - uStars * 0.22);

  // Shimmering layered aurora curtains at night
  if (uAurora > 0.001 && h > 0.0) {
    float az = atan(dir.x, -dir.z);
    vec3 glow = vec3(0.0);
    float t = uTime;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float x = az * (2.2 + fk * 0.7);
      float fold = (skyFbm(x + t * 0.08 + fk * 13.0) - 0.5) * 0.17
        + (skyNoise(az * 9.0 - t * 0.35 + fk * 5.0) - 0.5) * 0.03;
      float base = 0.12 + fk * 0.095 + fold;
      float above = h - base;
      float r1 = skyNoise(az * 60.0 + t * 0.9 + fk * 11.0);
      float r2 = skyNoise(az * 23.0 - t * 0.4 + fk * 3.0);
      float rays = 0.55 + 0.30 * r1 + 0.25 * r2;
      float reach = 0.11 + 0.18 * r2 + 0.06 * fk;
      float curtain = smoothstep(-0.015, 0.02, above) * exp(-max(above, 0.0) / reach * 2.1);
      float fringe = smoothstep(-0.04, 0.0, above) * (1.0 - smoothstep(0.0, 0.015, above));
      float surge = 0.38 + 0.62 * smoothstep(0.25, 0.85, skyFbm(az * 1.3 - t * 0.12 + fk * 7.0));
      float pulse = 0.85 + 0.15 * sin(t * 0.6 + fk * 2.0 + az * 3.0);
      vec3 tint = mix(vec3(0.42, 1.0, 0.78), vec3(0.14, 0.90, 0.56), smoothstep(0.0, 0.045, above));
      tint = mix(tint, vec3(0.52, 0.28, 0.90), smoothstep(0.09, 0.34, above));
      glow += (tint * curtain * rays + vec3(0.92, 0.34, 0.64) * fringe * 0.38)
        * surge * pulse * (0.58 - fk * 0.14);
    }
    // Subtle polar horizon emerald reflection
    glow += vec3(0.08, 0.24, 0.22) * exp(-hPos * 7.0) * 0.45;
    color += glow * uAurora;
  }

  // Seamless horizon-to-fog blend below eye level so distant ridges & ocean never show a sharp edge
  float belowFog = 1.0 - smoothstep(-0.04, 0.035, h);
  color = mix(color, uLow, belowFog * 0.92);

  // Sub-LSB dither prevents 8-bit sky gradient banding on mobile displays
  color += (skyHash2(gl_FragCoord.xy) - 0.5) / 255.0;

  gl_FragColor = vec4(color, 1.0);
}
