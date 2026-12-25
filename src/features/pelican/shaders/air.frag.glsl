uniform vec3 uColor;
uniform float uOpacity;
varying float vFade;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  // Soft elongated natural petal/flake/dust mote (never a harsh round glowing orb)
  vec2 e = vec2(d.x * 1.35, d.y * 0.92);
  float r2 = dot(e, e);
  if (r2 > 0.25) discard;
  float edge = 1.0 - r2 * 4.0;
  float alpha = edge * edge * vFade * uOpacity * 0.72;
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(uColor, alpha);
}
