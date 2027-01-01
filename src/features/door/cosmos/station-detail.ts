import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { IMAGE_LAYER } from '../constants';
import url from './station.glb?url';
import { warpObject } from './warp';

// Only the prototypes cross the network. A half-bay offset clears the centre sightline.
export async function loadStationDetail(station: THREE.Group, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Station HTTP ${response.status}`);
  const model = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '');
  const detail = new THREE.Group();
  const transform = new THREE.Matrix4();
  for (const sector of model.scene.children) {
    const count = Number(sector.userData.copies);
    for (const mesh of sector.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const bays = new THREE.InstancedMesh(mesh.geometry, mesh.material, count);
      for (let i = 0; i < count; i++) {
        transform.makeRotationY(((i + 0.5) * Math.PI * 2) / count);
        bays.setMatrixAt(i, transform);
      }
      bays.layers.enable(IMAGE_LAYER);
      detail.add(bays);
    }
  }
  if (signal.aborted) {
    detail.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        obj.material.dispose();
        obj.dispose();
      }
    });
    return;
  }
  warpObject(detail, true);
  detail.name = 'Sectors';
  station.add(detail);
}
