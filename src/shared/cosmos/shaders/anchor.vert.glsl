attribute vec3 aAnchorColor;
attribute float aAnchorMain;

varying vec2 vUv;
varying vec3 vColor;
varying float vMain;
varying float vAzimuth;

void main() {
  vUv = uv - 0.5;
  vColor = aAnchorColor;
  vMain = aAnchorMain;

  vec4 localPos = vec4(position, 1.0);
  vec3 centerObj = vec3(0.0);
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    centerObj = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #endif

  vAzimuth = atan(centerObj.z, centerObj.x);
  gl_Position = projectionMatrix * modelViewMatrix * localPos;
}
