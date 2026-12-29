import * as T from 'three';
import fragmentShader from './halo.glsl?raw';

// Reuse the lamp housings in the exported mesh, with one point per lantern.
export function halos(scene: T.Scene, zones: T.IUniform<T.Vector4>) {
  const bulbs: number[] = [];
  const seen = new Set<string>();
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh) || !o.name.startsWith('Marina')) return;
    if (!(o.material instanceof T.MeshStandardMaterial) || o.material.name !== 'Glow') return;
    const p = o.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < 10.4) continue;
      const x = p.getX(i),
        z = p.getZ(i);
      const key = `${Math.round(x / 4)}/${Math.round(z / 4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      bulbs.push(x, 10, z);
    }
  });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(bulbs, 3));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { zones },
    fragmentShader,
    vertexShader: `void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    p.xyz-=normalize(p.xyz)*.84;
    gl_Position=projectionMatrix*p;
    gl_PointSize=clamp(3800./max(1.,-p.z),4.,210.);
   }`,
  });
  scene.add(new T.Points(geometry, material));
}
