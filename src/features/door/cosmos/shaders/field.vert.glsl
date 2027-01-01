attribute vec3 tint;
attribute float diameter;
uniform float pixelRatio;
varying vec3 vTint;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * p;
  gl_PointSize = max(1., diameter * pixelRatio);
  vTint = tint;
}
