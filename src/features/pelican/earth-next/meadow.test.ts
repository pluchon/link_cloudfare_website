import * as T from 'three';
import { expect, test } from 'vitest';
import { casters } from './casters';
import { details } from './cycle';

function view(x: number, y: number, z: number, aim = x - 1) {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 2000);
  camera.position.set(x, y, z);
  camera.lookAt(aim, y, z);
  return camera;
}
function batch(name: string, positions: number[]) {
  const material = new T.MeshStandardMaterial();
  material.name = name.startsWith('Floret') ? 'Floret' : 'Crown';
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, positions.length);
  mesh.name = name;
  positions.forEach((x, i) => {
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(x, 64, -27));
  });
  return mesh;
}

test('scattered flowers keep their terrain anchor when crossing cells and returning', () => {
  const group = details();
  const plants = batch('FloretRose_0', [-481, -479, -340]);
  group.add(plants);
  group.step(view(-480, 65, -27), 1);
  expect(plants.count).toBe(2);
  const version = plants.instanceMatrix.version;
  group.step(view(-480.2, 65, -27), 2);
  expect(plants.instanceMatrix.version).toBe(version);
  group.step(view(-340, 65, -27), 3);
  expect(plants.count).toBe(1);
  expect(Array.from(plants.instanceMatrix.array.slice(12, 15))).toEqual([-340, 64, -27]);
  group.step(view(-480, 255, -27), 4);
  expect(plants.visible).toBe(false);
  group.step(view(-480, 65, -27), 5);
  expect(plants.count).toBe(2);
  expect(plants.instanceMatrix.array[12]).toBe(-481);
});

test('each tree is represented once across the two crown meshes', () => {
  const group = details();
  const close = batch('DetailElm_0', [-100, -180]);
  const far = batch('Elm_0', [-100, -180]);
  group.add(close);
  group.add(far);
  for (const x of [-100, -180]) {
    group.step(view(x, 65, -27, -140), 0);
    expect([close.count, far.count]).toEqual([1, 1]);
    expect(close.instanceMatrix.array[12]).toBe(x);
    expect(far.instanceMatrix.array[12]).not.toBe(x);
  }
});

test('high aerostats cannot cast a shadow even with spare budget', () => {
  const sun = casters();
  const balloon = new T.Mesh(new T.BoxGeometry());
  balloon.name = 'Aerostat1_-1';
  const mill = new T.Mesh(new T.BoxGeometry());
  sun.add(balloon, 'Craft');
  sun.add(mill, 'Craft');
  sun.fit(new T.Vector3(), true);
  expect(balloon.castShadow).toBe(false);
  expect(mill.castShadow).toBe(true);
});
