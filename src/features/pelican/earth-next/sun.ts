import * as T from 'three';
import { canopyShadows } from './canopy-shadows';
import { casters } from './casters';
import type { Quality } from './quality';
import type { Scatter } from './spatial';
/** Static casters. Snap the orthographic volume to whole shadow texels in light space. */
export function daylight(scene: T.Scene, renderer: T.WebGLRenderer) {
  const sun = new T.DirectionalLight();
  const direction = new T.Vector3();
  const candidate = new T.Vector3();
  const right = new T.Vector3();
  const up = new T.Vector3();
  const center = new T.Vector3();
  const focus = new T.Vector3();
  const shadow = sun.shadow;
  sun.castShadow = true;
  shadow.mapSize.set(2048, 2048);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const fill = new T.HemisphereLight();
  shadow.radius = 1.24;
  shadow.intensity = 0.92;
  scene.add(sun, sun.target, fill);
  const shadows = casters();
  const trees = canopyShadows(scene, shadow);
  let radius = 0;
  return {
    direction: new T.Uniform(direction),
    add(mesh: T.Mesh, material: string, group?: Scatter) {
      if (group && (material === 'Crown' || material === 'Leaves' || material === 'Frond'))
        trees.add(group);
      else shadows.add(mesh, material);
    },
    follow(camera: T.PerspectiveCamera, zone: T.Vector4, quality: Quality) {
      const { x, y, z, w } = zone;
      // Azimuth is measured from +Z towards +X. Interpolate angles so the
      // transition to the opposite coast never sweeps through the zenith.
      const azimuth = T.MathUtils.degToRad(62 + 11 * x + 155 * y + 71 * z + 48 * w);
      const elevation = T.MathUtils.degToRad(39 - 2 * x - 24 * y - 8 * z - 5 * w);
      candidate.setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
      sun.intensity = 3.48 - 0.16 * x - 0.45 * y - 2.97 * z - 0.32 * w;
      sun.color.setRGB(
        1 - 0.52 * z,
        0.824 - 0.36 * y - 0.17 * z - 0.04 * w,
        0.62 - 0.45 * y + 0.38 * z + 0.065 * w,
      );
      fill.color.setRGB(
        0.51 - 0.26 * z + 0.09 * y,
        0.72 - 0.37 * z - 0.14 * y,
        1 - 0.25 * z - 0.07 * y,
      );
      fill.groundColor.setRGB(0.54 - 0.33 * z, 0.49 - 0.29 * z, 0.69 - 0.27 * z);
      fill.intensity = 1.21 - 0.64 * z - 0.09 * y + 0.045 * w;
      const wide = camera.position.y >= 650;
      const extent = wide ? 1420 : camera.position.y > 250 ? 213 : quality.shadow;
      if (wide) focus.set(0, 65, 0);
      else
        camera
          .getWorldDirection(focus)
          .multiplyScalar(extent * 0.44)
          .add(camera.position);
      // Ignore the exponential tail of the zone blend. The sky, lighting
      // and cached depth map always use the same accepted direction.
      const rotate = direction.distanceToSquared(candidate) > 0.00024 ** 2;
      if (
        !rotate &&
        extent === radius &&
        shadow.mapSize.x === quality.map &&
        center.distanceToSquared(focus) < (extent * 0.055) ** 2
      )
        return;
      if (rotate) {
        direction.copy(candidate);
        right.crossVectors(shadow.camera.up, direction).normalize();
        up.crossVectors(direction, right);
      }
      shadow.mapSize.set(quality.map, quality.map);
      const reserved = trees.fit(focus, camera.position, extent, wide);
      radius = extent;
      const texel = (2 * radius) / shadow.mapSize.x;
      center.copy(focus);
      const u = up.dot(center);
      const v = right.dot(center);
      center.addScaledVector(up, Math.round(u / texel) * texel - u);
      center.addScaledVector(right, Math.round(v / texel) * texel - v);
      // Snap depth too, to keep stationary receivers on the same depth bins.
      const depth = direction.dot(center);
      center.addScaledVector(direction, Math.round(depth / texel) * texel - depth);
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(direction, 1800);
      shadow.camera.left = shadow.camera.bottom = -radius;
      shadow.camera.right = shadow.camera.top = radius;
      shadow.camera.near = 1;
      shadow.camera.far = 3600;
      shadow.camera.updateProjectionMatrix();
      shadow.normalBias = texel * (0.7 + 0.48 * Math.max(0, 0.63 - direction.y));
      shadow.bias = -(texel * 0.22) / (shadow.camera.far - shadow.camera.near);
      sun.updateMatrixWorld();
      sun.target.updateMatrixWorld();
      shadow.updateMatrices(sun);
      shadows.fit(center, wide, reserved, shadow.getFrustum());
      renderer.shadowMap.needsUpdate = true;
    },
    dispose() {
      shadow.dispose();
    },
  };
}
