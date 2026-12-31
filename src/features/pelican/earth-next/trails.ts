import * as T from 'three';
import bowFoam from './bow.glsl?raw';
import bowVertex from './bow-vertex.glsl?raw';
import foam from './foam.glsl?raw';

interface Track {
  at: (distance: number, p: T.Vector3) => T.Vector3;
}
export function wake(scene: T.Scene, path: Track, stern: number) {
  const g = new T.PlaneGeometry(1, 1, 1, 70);
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader:
      'varying vec2 st; void main(){st=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
    fragmentShader: foam,
  });
  m.forceSinglePass = true;
  const strip = new T.Mesh(g, m);
  strip.frustumCulled = false;
  scene.add(strip);
  const pos = g.getAttribute('position'),
    l = new T.Vector3(),
    r = new T.Vector3();
  return (d: number, t: number, rate: number) => {
    m.uniforms.time.value = t;
    for (let i = 0; i <= 70; i++) {
      const s = d + stern * 0.68 - i * 2 * rate;
      path.at(s - 1, l);
      path
        .at(s + 1, r)
        .sub(l)
        .normalize();
      const w = 4 + Math.min(i, 13) * 0.31 + i * 0.51 * rate;
      pos.setXYZ(i * 2, l.x - r.z * w, 0.084, l.z + r.x * w);
      pos.setXYZ(i * 2 + 1, l.x + r.z * w, 0.084, l.z - r.x * w);
    }
    pos.needsUpdate = true;
  };
}

// Two fans meet at the stem. The root runs just inside the actual waterline.
export function bowWave(scene: T.Scene, cargo: boolean) {
  const geometry = new T.BufferGeometry();
  const positions: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const length = cargo ? 56 : 46;
  const width = cargo ? 12.6 : 11;
  for (const side of [-1, 1]) {
    for (let j = 0; j <= 24; j++) {
      const u = j / 24;
      const hull = width * 0.445 * (1 - (1 - u) ** (cargo ? 3.35 : 3.1));
      for (let i = 0; i <= 5; i++) {
        const v = i / 5;
        const base = positions.length / 3;
        const spread = v * (0.5 + 5.4 * u) + 0.86 * u - 0.48;
        positions.push(length * (0.505 - 0.393 * u), 0, side * (hull + spread));
        uv.push(u, v);
        if (j && i) indices.push(base - 7, base - 1, base, base - 7, base, base - 6);
      }
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { time: { value: 0 }, power: { value: 1 } },
    vertexShader: bowVertex,
    fragmentShader: bowFoam,
  });
  m.forceSinglePass = true;
  const fan = new T.Mesh(geometry, m);
  scene.add(fan);
  return (ship: T.Object3D, t: number, rate: number) => {
    fan.position.copy(ship.position);
    fan.position.y = 0.09;
    fan.rotation.y = ship.rotation.y;
    m.uniforms.time.value = t;
    m.uniforms.power.value = rate * (cargo ? 0.89 : 1);
  };
}

export function plume(scene: T.Scene, path: Track, air: boolean, cargo: boolean) {
  const count = air ? 64 : 28;
  const g = new T.BufferGeometry();
  const p = new T.BufferAttribute(new Float32Array(count * 3), 3);
  const phase = new T.BufferAttribute(new Float32Array(count), 1);
  g.setAttribute('position', p);
  g.setAttribute('phase', phase);
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      height: { value: 720 },
      air: { value: air },
      density: { value: cargo ? 0.34 : 0.49 },
    },
    vertexShader: `attribute float phase;uniform float height;uniform bool air;uniform float density; varying float opacity;
 void main(){
 vec4 v=viewMatrix*vec4(position,1.);
 gl_Position=projectionMatrix*v;
 gl_PointSize=clamp(height*projectionMatrix[1][1]*(air?.6+phase*2.:1.15+4.18*phase)/max(1.,-v.z),1.,172.);
 opacity=(air?.085:density)*(1.-phase)*smoothstep(0.,air?.09:.04,phase)*smoothstep(1.,4.,gl_PointSize);
 }`,
    fragmentShader: `varying float opacity;void main(){
 vec2 q=gl_PointCoord*2.-1.;
 gl_FragColor=vec4(1.,.985,.94,opacity*pow(max(0.,1.-dot(q,q)),2.));
 }`,
  });
  const points = new T.Points(g, m);
  points.frustumCulled = false;
  scene.add(points);
  points.onBeforeRender = (renderer) => {
    m.uniforms.height.value = renderer.domElement.height;
  };
  const q = new T.Vector3();
  const origin = new T.Vector3();
  const stackX = cargo ? 24.46 : 4;
  const stackY = cargo ? 14.91 : 15.26;
  return (d: number, t: number, ship: T.Object3D) => {
    if (!air) origin.set(-stackX, stackY, 0).applyQuaternion(ship.quaternion).add(ship.position);
    for (let i = 0; i < count; i++) {
      const u = (i / count + t * (air ? 0.56 : 0.2)) % 1;
      if (air) path.at(d - (7 + u * 147), q);
      else {
        // At tight bends the stack follows the hull tangent before the wind takes over.
        path.at(d - stackX - u * (cargo ? 21 : 29), q);
        q.y += stackY;
        q.lerp(origin, 1 - T.MathUtils.smoothstep(u, 0, 0.26));
      }
      p.setXYZ(
        i,
        q.x + u * Math.sin(i * 7.2 + t),
        q.y + (air ? 0 : u * 12 + u * Math.cos(i * 2.6 + t)),
        q.z + u * (air ? 0.2 : 4) + u * Math.sin(i * 4.7),
      );
      phase.setX(i, u);
    }
    p.needsUpdate = phase.needsUpdate = true;
  };
}
