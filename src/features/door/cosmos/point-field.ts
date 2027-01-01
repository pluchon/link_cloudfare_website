import * as THREE from 'three';
import fragmentShader from './shaders/field.frag.glsl?raw';
import vertexShader from './shaders/field.vert.glsl?raw';

export function pointField(positions: Float32Array, colors: Float32Array, sizes: Float32Array) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('diameter', new THREE.BufferAttribute(sizes, 1));
  const uniforms = { strength: { value: 0 }, pixelRatio: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.visible = false;
  return {
    points,
    show(scale: number, opacity: number, ratio: number) {
      points.visible = opacity > 0.001;
      points.scale.setScalar(scale);
      uniforms.strength.value = opacity;
      uniforms.pixelRatio.value = ratio;
    },
    dispose() {
      points.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
