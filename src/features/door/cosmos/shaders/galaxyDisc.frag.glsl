precision highp float;
uniform float uTime;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vCore;
varying vec3 vArm;
varying vec3 vRim;
varying float vType;
varying float vSeed;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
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

void main() {
  if (uOpacity <= 0.005) discard;
  vec2 p = vUv * 2.0;
  float r = length(p);
  if (r > 1.0) discard;

  float edgeFade = (1.0 - smoothstep(0.28, 1.0, r));
  float spin = uTime * 0.065 + vSeed * 6.283;
  float cs = cos(spin);
  float sn = sin(spin);
  vec2 q = mat2(cs, -sn, sn, cs) * p;
  float theta = atan(q.y, q.x);

  float core = exp(-r * r * 36.0) * 1.45;
  float halo = exp(-r * 5.8) * 0.3;
  float arms = 0.0;
  float knots = 0.0;
  float dust = 1.0;

  if (vType > 2.5) {
    core = exp(-r*r*19.0)*1.3;
    arms = exp(-r*3.6)*0.85;
    halo = 0.29 * exp(-r*1.8);
  } else if (vType > 1.5) {
    float delta = (r - 0.6) * 8.0;
    float ring = exp(-delta * delta) * (0.68 + 0.32 * cos(theta * 3.0 + vSeed * 4.0));
    float n = noise2(q * 8.0 + vSeed * 7.0);
    arms = ring * (0.65 + 0.55 * n) * 0.88;
    knots = ring * smoothstep(0.62, 0.92, n) * 0.42;
  } else if (vType > 0.5) {
    float bar = exp(-q.x * q.x * 9.0 - q.y * q.y * 72.0) * (1.0 - smoothstep(0.1, 0.5, abs(q.x))) * 1.05;
    float phase = 2.0 * theta - 5.2 * log(max(r, 0.24) / 0.24);
    float spiral = pow(0.5 + 0.5 * cos(phase), 3.2) * smoothstep(0.18, 0.38, r) * exp(-r * 2.5);
    float n = noise2(q * 10.0 + vSeed * 5.0);
    arms = bar + spiral * (0.65 + 0.75 * n);
    knots = spiral * smoothstep(0.56, 0.9, n) * 0.58;
    dust = 1.0 - 0.52 * pow(0.5 - 0.5 * cos(phase + 0.48), 3.4) * smoothstep(0.2, 0.48, r);
  } else {
    float phase = 2.0 * theta - 5.8 * log(r + 0.08);
    float spiral = pow(0.5 + 0.5 * cos(phase), 2.8) * exp(-r * 2.6);
    float n = noise2(q * 11.0 + vSeed * 9.0);
    arms = spiral * (0.6 + 0.8 * n) * smoothstep(0.05, 0.2, r);
    knots = spiral * smoothstep(0.6, 0.9, n) * 0.55;
    dust = 1.0 - 0.55 * pow(0.5 - 0.5 * cos(phase + 0.42), 3.4) * smoothstep(0.1, 0.42, r);
  }

  vec3 col =
    vCore * (core + halo) +
    vArm * arms * dust +
    vRim * knots;
  float a = clamp((core + halo + arms + knots) * edgeFade * uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(col * mix(0.88, 1.0, a), a);
}
