attribute vec3 aInstCore;
attribute vec3 aInstArm;
attribute vec3 aInstRim;
attribute float aInstType;
attribute float aInstSeed;

varying vec2 vUv;
varying vec3 vCore;
varying vec3 vArm;
varying vec3 vRim;
varying float vType;
varying float vSeed;

void main() {
  vUv = uv - 0.5;
  vCore = aInstCore;
  vArm = aInstArm;
  vRim = aInstRim;
  vType = aInstType;
  vSeed = aInstSeed;
  vec4 localPos = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * localPos;
}
