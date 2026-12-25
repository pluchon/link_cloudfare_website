attribute float aSeed;
uniform float uTime;
uniform vec3 uEye;
uniform vec3 uMove;
uniform vec3 uBox;
uniform float uSway;
uniform float uSize;
uniform float uAmount;
varying float vFade;

void main() {
  vec3 p = position + uMove * uTime;
  p.x += sin(uTime * 1.5 + aSeed * 12.0) * uSway;
  p.z += cos(uTime * 1.3 + aSeed * 9.0) * uSway;
  vec3 rel = mod(p - uEye + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 edge = smoothstep(vec3(0.0), vec3(4.0), uBox * 0.5 - abs(rel));
  vFade = edge.x * edge.y * edge.z * step(aSeed, uAmount);
  vec4 mv = modelViewMatrix * vec4(uEye + rel, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((uSize * 210.0) / max(1.0, -mv.z), 1.2, 8.5);
}
