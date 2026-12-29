import * as T from 'three';

import { casters } from './casters';
/** Static casters. Snap the orthographic volume to whole shadow texels in light space. */
export function daylight(scene: T.Scene, renderer: T.WebGLRenderer) {
  const sun = new T.DirectionalLight(0xffe1b6, 2.75);
  const direction = new T.Vector3(420, 875, 450).normalize();
  const right = new T.Vector3().crossVectors(sun.up, direction).normalize();
  const up = new T.Vector3().crossVectors(direction, right);
  const center = new T.Vector3();
  const focus = new T.Vector3();
  const shadow = sun.shadow;
  sun.castShadow = true;
  shadow.mapSize.set(2048, 2048);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const fill = new T.HemisphereLight(0xc8e5ff, 0xbcaac5, 1.55);
  scene.add(sun, sun.target, fill);
  const shadows = casters();
  let radius = 0;
  return {
    add: shadows.add,
    follow(camera: T.PerspectiveCamera, zone: T.Vector4) {
      const { x, y, z, w } = zone;
      sun.intensity = 2.75 - 2.24 * z - 0.44 * y - 0.18 * x - 0.52 * w;
      sun.color.setRGB(
        1 - 0.55 * z,
        0.75 - 0.37 * y - 0.23 * z,
        0.47 - 0.32 * y + 0.52 * z + 0.19 * w,
      );
      fill.color.setRGB(0.58 - 0.34 * z, 0.78 - 0.44 * z - 0.22 * y, 1 - 0.33 * z);
      fill.intensity = 1.55 - 0.96 * z - 0.26 * y;
      const wide = camera.position.y >= 650;
      const extent = wide ? 1420 : 213;
      if (wide) focus.set(0, 65, 0);
      else camera.getWorldDirection(focus).multiplyScalar(75).add(camera.position);
      if (extent === radius && center.distanceToSquared(focus) < 32 * 32) return;
      shadows.fit(focus, wide);
      radius = extent;
      const texel = (2 * radius) / shadow.mapSize.x;
      center.copy(focus);
      for (const axis of [up, right]) {
        const v = axis.dot(center);
        center.addScaledVector(axis, Math.round(v / texel) * texel - v);
      }
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(direction, 1800);
      Object.assign(shadow.camera, {
        left: -radius,
        right: radius,
        top: radius,
        bottom: -radius,
        near: 1,
        far: 3600,
      });
      shadow.camera.updateProjectionMatrix();
      shadow.normalBias = texel * 0.86;
      shadow.bias = -0.000022;
      renderer.shadowMap.needsUpdate = true;
    },
    dispose() {
      shadow.dispose();
    },
  };
}
