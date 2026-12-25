import * as THREE from 'three';
import lensSource from './shaders/warp-lens.glsl?raw';
import projectSource from './shaders/warp-project.glsl?raw';
import tintSource from './shaders/warp-tint.glsl?raw';

// 让场景里的几何体也服从黑洞的光学。星空和吸积盘在全屏着色器里追光线，自然是弯的；
// 星球、探测器这些是普通网格，不处理就一直走直线，俯冲时星空往前收拢、它们却纹丝不动。
//
// 这里按顶点改「看到它的方向」，距离不变，所以深度和遮挡还是对的：
// 1. 引力透镜：点质量透镜方程的主像 θ = (β + √(β² + 4θE²)) / 2，θE² = 2·Dls / (Dl·Ds)（Rs = 1）。
//    每个顶点各算各的，靠近黑洞背后的轨道、空间站、探测器和星球自然被切向拉伸弯曲成真正的相对论引力弧。
//    为什么此前大尺寸网格（如空间站）跨过视线轴心时会在中间鼓出一团大黑盘？
//    因为主像恒有 θ >= θE（爱因斯坦环以内是空的焦散孔），但当一个三角形的三个顶点分居视线轴两侧时，
//    顶点被推向爱因斯坦环上下两端（±θE），光栅化器用平面三角形直接连线，就会横穿 θ < θE 的禁区！
//    因此在片元着色器中做逐像素焦散孔校验（fTheta < 0.95 * exactTheta），在完整保留爱因斯坦环弧形形变的同时，
//    精准剔除横穿轴心焦散孔的非法三角面片弦内像素。
//    方程还有一个解 θ = (β - √(β² + 4θE²)) / 2：黑洞另一侧、爱因斯坦环以内的次像，是翻转的。
//    uWarpImage = 1 时走这个解，由 scene.ts 再画一遍。
// 2. 相对论光行差：和全屏着色器相反方向的同一个变换（那边是从看到的方向换回静止系），
//    再按多普勒因子调亮度和冷暖，前方变亮变蓝。
export const warpBeta = { value: 0 };
export const warpImage = { value: 0 };
export const warpCenter = { value: new THREE.Vector3() };
export const warpScale = { value: 1 };

export const warpGlsl = lensSource;

// 给 three 自带的材质接上弯折。同一个函数引用，所有材质共用一份着色器缓存键
function injectWarp(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uWarpBeta = warpBeta;
  shader.uniforms.uWarpImage = warpImage;
  shader.uniforms.uWarpCenter = warpCenter;
  shader.uniforms.uWarpScale = warpScale;
  shader.vertexShader =
    warpGlsl + shader.vertexShader.replace('#include <project_vertex>', projectSource);
  shader.fragmentShader =
    'uniform float uWarpImage;\nuniform vec3 uWarpCenter;\nvarying vec3 vWarpTint;\nvarying float vWarpCull;\nvarying vec3 vWarpRel;\nvarying vec3 vOrigRel;\nvarying float vTe2;\n' +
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
const lensUp = new THREE.Vector3();

export function lensPoint(
  p: THREE.Vector3,
  camera: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  out.copy(p);
  const dl = camera.length();
  lensH.copy(camera).multiplyScalar(-1 / dl);
  const z = p.dot(lensH);
  if (z <= 0) return out;
  lensDir.copy(p).sub(camera);
  const ds = lensDir.length();
  if (ds < 1e-4) return out;
  lensDir.multiplyScalar(1 / ds);
  const cb = THREE.MathUtils.clamp(lensDir.dot(lensH), -1, 1);
  let b = Math.acos(cb);
  const te2 = Math.min((2 * z) / (dl * (dl + z)), 1);
  lensSide.copy(lensDir).addScaledVector(lensH, -cb);
  let sl = lensSide.length();
  lensUp.set(0, 1, 0).addScaledVector(lensH, -lensH.y);
  const upLen = lensUp.length();
  if (upLen > 1e-4) {
    lensUp.multiplyScalar(1 / upLen);
    const sy = lensSide.dot(lensUp);
    const sgn = sy >= 0 ? 1 : -1;
    const minSy = 0.14 * Math.sqrt(te2);
    if (Math.abs(sy) < minSy) {
      lensSide.addScaledVector(lensUp, sgn * Math.sqrt(sy * sy + minSy * minSy) - sy);
      sl = lensSide.length();
      b = Math.max(b, sl);
    }
  }
  const t = Math.min(0.5 * (b + Math.sqrt(b * b + 4 * te2)), 3.14);
  if (sl <= 1e-5) return out;
  lensSide.multiplyScalar(Math.sin(t) / sl);
  return out
    .copy(camera)
    .addScaledVector(lensH, ds * Math.cos(t))
    .addScaledVector(lensSide, ds);
}
