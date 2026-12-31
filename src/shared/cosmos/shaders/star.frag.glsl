precision highp float;
varying vec3 vColor;
varying float vAlpha;
varying float vFlare;
varying float vSeed;

void main() {
  if (vAlpha <= 0.005) discard;
  vec2 p = gl_PointCoord - 0.5;
  float d2 = dot(p, p);
  if (d2 > 0.25) discard;

  // 纯圆润各向同性星际尘埃微团（无扁平方向，转动视角绝不显旋转或线条感）
  if (vFlare < -0.5) {
    float r2 = d2 * 4.0;
    float edge = 1.0 - smoothstep(0.18, 1.0, r2);
    float puff = exp(-r2 * 3.1) * 0.22 + exp(-r2 * 11.5) * 0.1;
    float a = clamp(puff * edge * vAlpha, 0.0, 0.3);
    gl_FragColor = vec4(vColor * a, a);
    return;
  }

  float r = sqrt(d2) * 2.0;
  float core = exp(-r * r * 36.0) * 1.48;
  float halo = exp(-r * 6.0) * 0.24;
  float shape = (core + halo) * (1.0 - smoothstep(0.65, 1.0, r));

  if (vFlare > 0.5) {
    float ang = vSeed * 6.28318;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 q = mat2(cs, -sn, sn, cs) * p * 2.0;
    float sx = exp(-abs(q.y) * 34.0) * exp(-abs(q.x) * 3.6);
    float sy = exp(-abs(q.x) * 34.0) * exp(-abs(q.y) * 3.6);
    shape += (sx + sy) * 0.72 * (1.0 - smoothstep(0.68, 1.0, r));
  }

  vec3 tint = mix(vColor, vec3(1.0), smoothstep(0.35, 1.05, core));
  float a = clamp(shape * vAlpha, 0.0, 1.0);
  gl_FragColor = vec4(tint * mix(0.78, 1.0, a), a);
}
