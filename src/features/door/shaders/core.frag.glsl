
precision highp float;
uniform float uOpacity;
void main() {
  if (uOpacity <= 0.004) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float r2 = dot(uv, uv);
  if (r2 > 0.25) discard;
  float core = exp(-r2 * 44.0);
  float halo = exp(-r2 * 12.0) * 0.28;
  vec3 col = mix(vec3(1.0, 0.78, 0.47), vec3(1.0, 0.96, 0.88), core);
  float a = clamp((core + halo) * uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(col * a, a);
}
