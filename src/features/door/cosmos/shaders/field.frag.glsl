varying vec3 vTint;
uniform float strength;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d,d);
  float core = 1.0 - smoothstep(0.0, 0.85, r2);
  gl_FragColor = vec4(vTint, strength * core);
}
