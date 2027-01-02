import * as THREE from 'three';
import lensSource from './shaders/warp-lens.glsl?raw';
import projectSource from './shaders/warp-project.glsl?raw';
import tintSource from './shaders/warp-tint.glsl?raw';

// 盘面与天空按光线成像。有限距离的实体只做连续、有界的主像偏折，
// 避免光轴两侧的相邻顶点被投到爱因斯坦环的相反两边。
export const warpBeta = { value: 0 };
export const warpCenter = { value: new THREE.Vector3() };
export const warpScale = { value: 1 };

export const warpGlsl = lensSource;

// 给 three 自带的材质接上弯折。同一个函数引用，所有材质共用一份着色器缓存键
function injectWarp(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uWarpBeta = warpBeta;
  shader.uniforms.uWarpCenter = warpCenter;
  shader.uniforms.uWarpScale = warpScale;
  shader.vertexShader =
    warpGlsl + shader.vertexShader.replace('#include <project_vertex>', projectSource);
  shader.fragmentShader =
    'varying vec3 vWarpTint;\n' +
    shader.fragmentShader.replace('#include <tonemapping_fragment>', tintSource);
}

export function warpMaterial(material: THREE.Material) {
  material.onBeforeCompile = injectWarp;
}

// 整棵子树都接上。cull=false 时关掉视锥剔除：光行差会把画面外的东西挪进画面，按原位置剔除会突然消失
export function warpObject(root: THREE.Object3D, cull: boolean) {
  root.traverse((object) => {
    const material = (object as THREE.Mesh).material;
    if (!material) return;
    for (const item of Array.isArray(material) ? material : [material]) warpMaterial(item);
    if (!cull) object.frustumCulled = false;
  });
}

// 和 spaceWarp 的透镜那段一样的算法，给标注和点击判定用：它们要跟着画面上的像走。
// 标注和点击只在不俯冲时才有，所以不算光行差
const lensH = new THREE.Vector3();
const lensDir = new THREE.Vector3();
const lensSide = new THREE.Vector3();

export function lensPoint(
  p: THREE.Vector3,
  camera: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  out.copy(p);
  const dl = camera.length();
  if (dl < 1e-4) return out;
  lensH.copy(camera).multiplyScalar(-1 / dl);
  const z = p.dot(lensH);
  if (z <= 0) return out;
  lensDir.copy(p).sub(camera);
  const ds = lensDir.length();
  if (ds < 1e-4) return out;
  lensDir.multiplyScalar(1 / ds);
  const cb = THREE.MathUtils.clamp(lensDir.dot(lensH), -1, 1);
  const te2 = Math.min((2 * z) / (dl * (dl + z)), 1);
  lensSide.copy(lensDir).addScaledVector(lensH, -cb);
  const gain = te2 / Math.max(lensSide.lengthSq() + te2, 1e-7);
  lensDir.addScaledVector(lensSide, gain).normalize();
  return out.copy(camera).addScaledVector(lensDir, ds);
}
