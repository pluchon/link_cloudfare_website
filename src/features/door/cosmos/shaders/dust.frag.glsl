  precision highp float;

  uniform float uDive;
  uniform float uDustAlpha;
  uniform float uHoleTheme;

  varying float vSeed;
  varying float vFade;
  varying float vHeat;

  void main() {
    if (uDustAlpha <= 0.005) discard;
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float core = (1.0 - smoothstep(0.0, 0.5, d));
    float t0 = 1.0 - step(0.5, uHoleTheme);
    float t1 = step(0.5, uHoleTheme) * (1.0 - step(1.5, uHoleTheme));
    float t2 = step(1.5, uHoleTheme) * (1.0 - step(2.5, uHoleTheme));
    float t3 = step(2.5, uHoleTheme) * (1.0 - step(3.5, uHoleTheme));
    float t4 = step(3.5, uHoleTheme);
    vec3 cool = t0 * vec3(1.0, 0.55, 0.3)
      + t1 * vec3(0.92, 0.44, 0.78)
      + t2 * vec3(0.26, 0.82, 1.0)
      + t3 * vec3(0.24, 0.92, 0.66)
      + t4 * vec3(1.0, 0.48, 0.32);
    vec3 warm = t0 * vec3(1.0, 0.9, 0.78)
      + t1 * vec3(1.0, 0.9, 0.96)
      + t2 * vec3(1.0, 0.94, 0.76)
      + t3 * vec3(0.92, 1.0, 0.90)
      + t4 * vec3(1.0, 0.93, 0.88);
    vec3 col = mix(cool, warm, clamp(vHeat + vSeed * 0.25, 0.0, 1.0));
    float a = core * core * vFade * (0.22 + 0.78 * uDive) * uDustAlpha;
    gl_FragColor = vec4(col * a, a);
    #include <colorspace_fragment>
  }
