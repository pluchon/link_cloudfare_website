import * as T from 'three';
import ripple from './ripple.glsl?raw';

export function seaSpray(scene: T.Scene) {
  const plane = new T.PlaneGeometry(2, 2);
  plane.rotateX(-Math.PI / 2);
  const ages = new T.InstancedBufferAttribute(new Float32Array(16), 1);
  plane.setAttribute('phase', ages);
  const rings = new T.InstancedMesh(
    plane,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute float phase;varying vec2 local;varying float age;
 void main(){local=position.xz;age=phase;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: ripple,
    }),
    16,
  );
  rings.frustumCulled = false;
  scene.add(rings);
  const node = new T.Object3D();
  const g = new T.BufferGeometry();
  const pos = new T.BufferAttribute(new Float32Array(54 * 3), 3);
  const life = new T.BufferAttribute(new Float32Array(54), 1);
  g.setAttribute('position', pos);
  g.setAttribute('life', life);
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { height: { value: 720 } },
    vertexShader: `uniform float height;attribute float life;varying float alpha;
 void main(){
 vec4 v=viewMatrix*vec4(position,1.);
 gl_Position=projectionMatrix*v;
 gl_PointSize=clamp(height*projectionMatrix[1][1]*(.22+life*1.54)/max(1.,-v.z),1.,179.);
 alpha=.54*(1.-life)*smoothstep(0.,.13,life)*smoothstep(1.,4.,gl_PointSize);}`,
    fragmentShader: `varying float alpha;void main(){vec2 r=gl_PointCoord*2.-1.;
 gl_FragColor=vec4(.91,.99,1.,alpha*pow(max(0.,1.-dot(r,r)),2.));}`,
  });
  const cloud = new T.Points(g, mat);
  cloud.frustumCulled = false;
  cloud.onBeforeRender = (r) => {
    mat.uniforms.height.value = r.domElement.height;
  };
  scene.add(cloud);
  return {
    reset() {
      rings.count = 0;
      cloud.visible = false;
    },
    ring(x: number, y: number, z: number, age: number, r: number, slope = 0) {
      if (age < 0 || age >= 1) return;
      node.position.set(x, y + 0.053, z);
      node.rotation.x = slope;
      node.scale.setScalar(r * (0.18 + 0.82 * Math.sqrt(age)));
      node.updateMatrix();
      ages.setX(rings.count, age);
      rings.setMatrixAt(rings.count++, node.matrix);
    },
    blow(origin: T.Vector3, t: number) {
      if (t < 0 || t > 5.6) return;
      cloud.visible = true;
      for (let i = 0; i < 54; i++) {
        const u = (i / 54 + t * 0.49) % 1;
        const start = t - u / 0.49;
        const force = Math.min(1, start * 3, (3.55 - start) * 1.3);
        const spread = u * u * (1.3 + 1.38 * Math.sin(i * 31.38));
        pos.setXYZ(
          i,
          origin.x - 3 * u + spread * Math.cos(i * 2.3),
          origin.y + force * u * (16 - 8.8 * u) + u * Math.sin(i * 5.1),
          origin.z + spread * Math.sin(i * 2.3),
        );
        life.setX(i, force > 0 ? u : 1);
      }
      pos.needsUpdate = life.needsUpdate = true;
    },
    flush() {
      rings.visible = rings.count > 0;
      if (rings.visible) ages.needsUpdate = rings.instanceMatrix.needsUpdate = true;
    },
  };
}
