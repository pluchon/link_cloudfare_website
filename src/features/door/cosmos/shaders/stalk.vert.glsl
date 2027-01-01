attribute float aTop;
attribute vec3 aColor;
varying float vTop;
varying vec3 vColor;
varying vec2 vXZ;
void main() {
  vTop = aTop;
  vColor = aColor;
  vXZ = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
