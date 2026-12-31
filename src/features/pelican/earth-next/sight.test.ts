import * as T from 'three';
import { expect, test } from 'vitest';
import { canopyShadows } from './canopy-shadows';
import { details } from './cycle';
import { qualityController, tiers } from './quality';
import { Scatter, SurveyView } from './spatial';

function plants(name: string, positions: number[]) {
  const material = new T.MeshStandardMaterial();
  material.name = 'Crown';
  const mesh = new T.InstancedMesh(new T.BoxGeometry(2, 4, 2), material, positions.length);
  mesh.name = name;
  for (let i = 0; i < positions.length; i++)
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 0, positions[i]));
  return mesh;
}

test('cell bounds include nonuniform scale and rotation, keeping only nearby cells behind the eye', () => {
  const batch = plants('Elm_0', [-91, 12, 175]);
  batch.setMatrixAt(
    0,
    new T.Matrix4()
      .makeRotationZ(Math.PI / 2)
      .scale(new T.Vector3(2, 3, 1))
      .setPosition(0, 0, -91),
  );
  const group = new Scatter(batch, 160);
  const view = new SurveyView();
  const camera = new T.PerspectiveCamera(68, 1, 0.1, 900);
  expect(view.update(camera)).toBe(true);
  expect(group.cells.length).toBe(3);
  expect(group.cells[0].bounds.max.x).toBeCloseTo(6);
  expect(group.cells.map((c) => view.sees(c.bounds, 500))).toEqual([true, true, false]);
  expect(view.update(camera)).toBe(false);
  camera.rotateY(Math.PI);
  expect(view.update(camera)).toBe(true);
  expect(group.cells.map((c) => view.sees(c.bounds, 500))).toEqual([false, true, true]);
  camera.updateProjectionMatrix();
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  expect(view.update(camera)).toBe(true);
});

test('padding preserves the optical axis at distant world coordinates', () => {
  const camera = new T.PerspectiveCamera(46, 16 / 9, 0.16, 23000);
  const view = new SurveyView();
  camera.position.set(-502, 67.04, -63);
  for (let i = 0; i < 16; i++) {
    camera.rotation.set(-0.18, (i * Math.PI) / 8, 0, 'YXZ');
    view.update(camera);
    const p = camera.getWorldDirection(new T.Vector3()).multiplyScalar(6).add(camera.position);
    expect(view.frustum.containsPoint(p)).toBe(true);
  }
});

test('palm fronds pair with the distant trunk instead of drawing both crowns', () => {
  const renderer = details();
  const near = plants('DetailCoconut_0', [-34, -142, 88]);
  const far = plants('Coconut_0', [-34, -142, 88]);
  for (const mesh of [near, far]) {
    if (mesh.material instanceof T.MeshStandardMaterial) mesh.material.name = 'Frond';
    renderer.add(mesh);
  }
  const camera = new T.PerspectiveCamera(68, 1, 0.1, 900);
  renderer.step(camera, 0);
  expect([near.count, far.count]).toEqual([1, 1]);
  expect(far.instanceMatrix.array[14]).toBe(-142);
  camera.rotateY(Math.PI);
  renderer.step(camera, 1);
  expect([near.count, far.count]).toEqual([0, 1]);
  expect(far.instanceMatrix.array[14]).toBe(88);
});

test('turn in place swaps visible trees and retains the close buffer, even within a cell', () => {
  const renderer = details();
  const near = plants('DetailElm_0', [-75, 12, 76, 110]);
  const far = plants('Elm_0', [-75, 12, 76, 110]);
  renderer.add(near);
  renderer.add(far);
  const camera = new T.PerspectiveCamera(70, 1, 0.1, 1000);
  renderer.step(camera, 0);
  expect([near.count, far.count]).toEqual([2, 0]);
  camera.rotateY(Math.PI);
  renderer.step(camera, 1);
  expect([near.count, far.count]).toEqual([2, 1]);
  expect(near.instanceMatrix.array[30]).toBe(76);
  renderer.step(camera, 2, tiers[3]);
  expect([near.count, far.count]).toEqual([1, 2]);
  camera.position.y = 300;
  camera.lookAt(0, 0, 0);
  renderer.step(camera, 3);
  expect(near.count).toBe(0);
  expect(far.count).toBeGreaterThan(0);
});

test('mid field shares real roots and overlaps the 18–28 metre handover', () => {
  const renderer = details();
  const near = plants('FloretRose_0', [-8, -22, -58, -83, -117]);
  const mid = renderer.flowers.add(near, new T.MeshBasicMaterial());
  const camera = new T.PerspectiveCamera(70, 1, 0.1, 1000);
  renderer.step(camera, 0);
  expect([near.count, mid?.count]).toEqual([2, 3]);
  expect(mid?.instanceMatrix.array[14]).toBe(near.instanceMatrix.array[30]);
  renderer.step(camera, 1, tiers[2]);
  expect(mid?.count).toBe(2);
  camera.rotateY(Math.PI);
  renderer.step(camera, 2);
  expect(mid?.count).toBe(0);
});

test('canopy depth pass uses original low silhouettes even behind the color camera', () => {
  const scene = new T.Scene();
  const shadow = new T.DirectionalLight().shadow;
  const trees = canopyShadows(scene, shadow);
  const low = plants('Elm_0', [-55, 29, 890]);
  trees.add(new Scatter(low, 160));
  low.count = 0;
  const eye = new T.Vector3();
  expect(trees.fit(eye, eye, 116, false)).toBe(24);
  const proxy = scene.children[0];
  expect(proxy.intersectsFrustum(new T.Frustum())).toBe(false);
  expect(proxy.intersectsFrustum(shadow.getFrustum())).toBe(true);
  expect(trees.fit(eye, eye, 116, true)).toBe(0);
});

test('only consecutive slow windows lower quality, in order, without recovery or hidden-tab penalties', () => {
  const q = qualityController();
  let now = 0;
  function windowOf(dt: number) {
    q.sample(now);
    for (let i = 0; i < 1500 / dt; i++) {
      now += dt;
      q.sample(now);
    }
  }
  windowOf(30);
  windowOf(30);
  windowOf(15);
  q.pause();
  now += 30000;
  windowOf(30);
  windowOf(30);
  expect(q.level).toBe(0);
  windowOf(30);
  expect(q.current.scale).toBeLessThan(tiers[0].scale);
  expect(q.current.flowers).toBe(85);
  windowOf(15);
  windowOf(15);
  expect(q.level).toBe(1);
  for (let i = 0; i < 3; i++) windowOf(30);
  expect(q.current.flowers).toBeLessThan(85);
  expect(q.current.shadow).toBeLessThan(tiers[0].shadow);
  expect(q.current.map).toBe(2048);
  for (let i = 0; i < 6; i++) windowOf(30);
  expect(q.current.map).toBe(1024);
  expect(q.current.tree).toBeLessThan(80);
  windowOf(15);
  expect(q.level).toBe(3);
});
