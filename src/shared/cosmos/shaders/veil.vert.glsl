attribute vec3 aVeilWarm;
attribute vec3 aVeilCool;
attribute float aVeilSeed;
attribute float aVeilGain;

varying vec2 vUv;
varying vec3 vWarm;
varying vec3 vCool;
varying float vSeed;
varying float vGain;

void main() {
  vUv = uv - 0.5;
  vWarm = aVeilWarm;
  vCool = aVeilCool;
  vSeed = aVeilSeed;
  vGain = aVeilGain;
  vec4 localPos = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * localPos;
}
