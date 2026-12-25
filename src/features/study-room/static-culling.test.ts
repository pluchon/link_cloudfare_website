import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from 'three';
import { expect, it } from 'vitest';
import { createRoomCulling, partitionStatic } from './static-culling';

it('culls whole cells without losing triangles for shadow passes or picking', () => {
  const geo = new BufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array([-4, 0, 0, -3, 0, 0, -4, 1, 0, 3, 0, 0, 4, 0, 0, 3, 1, 0]),
      3,
    ),
  );
  geo.setIndex(Array.from({ length: 2000 }, () => [0, 1, 2, 3, 4, 5]).flat());
  const root = new Group();
  root.name = 'Decor_Lounge';
  const mesh = new Mesh(geo, new MeshBasicMaterial());
  root.add(mesh);
  const update = createRoomCulling(root);
  const camera = new PerspectiveCamera(45, 1, 0.1, 30);
  const render = () =>
    mesh.onBeforeRender({} as WebGLRenderer, new Scene(), camera, geo, mesh.material, new Group());
  for (const x of [3.5, -3.5]) {
    camera.position.set(x, 0, 3);
    update(camera);
    const version = geo.index?.version;
    update(camera);
    expect(geo.index?.version).toBe(version);
    expect(geo.drawRange.count).toBe(Infinity);
    render();
    expect(geo.drawRange.count).toBe(6000);
    expect(geo.index?.getX(0)).toBe(x > 0 ? 3 : 0);
    expect(geo.index?.getX(6000)).toBe(x > 0 ? 0 : 3);
    mesh.onAfterRender({} as WebGLRenderer, new Scene(), camera, geo, mesh.material, new Group());
  }
  expect(partitionStatic(new BufferGeometry())).toBeUndefined();
});
