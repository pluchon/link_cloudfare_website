import * as T from 'three';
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

export function plume(scene: T.Scene, path: Track, air: boolean) {
  const count = air ? 64 : 22;
  const g = new T.BufferGeometry();
  const p = new T.BufferAttribute(new Float32Array(count * 3), 3);
  const phase = new T.BufferAttribute(new Float32Array(count), 1);
  g.setAttribute('position', p);
  g.setAttribute('phase', phase);
  const m = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { height: { value: 720 }, air: { value: air } },
    vertexShader: `attribute float phase;uniform float height;uniform bool air; varying float opacity;
 void main(){
 vec4 v=viewMatrix*vec4(position,1.);
 gl_Position=projectionMatrix*v;
 gl_PointSize=clamp(height*projectionMatrix[1][1]*(air?.6+phase*2.:.93+3.55*phase)/max(1.,-v.z),1.,172.);
 opacity=(air?.085:.38)*(1.-phase)*smoothstep(0.,.09,phase)*smoothstep(1.,4.,gl_PointSize);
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
  return (d: number, t: number) => {
    for (let i = 0; i < count; i++) {
      const u = (i / count + t * (air ? 0.56 : 0.2)) % 1;
      path.at(d - (air ? 7 + u * 147 : 4 + u * 29), q);
      p.setXYZ(
        i,
        q.x + u * Math.sin(i * 7.2 + t),
        q.y + (air ? 0 : 15.26 + u * 11 + u * Math.cos(i * 2.6 + t)),
        q.z + u * (air ? 0.2 : 4) + u * Math.sin(i * 4.7),
      );
      phase.setX(i, u);
    }
    p.needsUpdate = phase.needsUpdate = true;
  };
}
