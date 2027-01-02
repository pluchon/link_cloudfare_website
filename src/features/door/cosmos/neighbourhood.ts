import { mulberry32 } from '@shared/utils/prng';
import * as THREE from 'three';
import { pointField } from './point-field';

const fade = THREE.MathUtils.smoothstep;

// Artistic stellar populations. Survey galaxies are loaded separately from DR17.
function stellarDisc(count: number, seed: number) {
  const rand = mulberry32(seed);
  const bell = () => rand() + rand() + rand() - 1.5;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const bulge = i < count * 0.21;
    const radius = bulge ? rand() ** 0.86 : 0.125 + rand() ** 1.16 * 0.875;
    // Two arms leave the ends of the bar. Fainter spurs break up the winding.
    // Avoid correlating scatter with arm parity. Both arms need diffuse disc stars.
    const spur = i % 5 === 0 && radius > 0.27;
    const phase =
      Math.log(Math.max(radius, 0.2) / 0.2) * 3.7 +
      (i % 2) * Math.PI +
      (spur ? 1.18 : 0) +
      0.08 * Math.sin(22 * radius);
    const angle = bulge ? rand() * Math.PI * 2 : phase + bell() * (i % 5 === 1 ? 1.95 : 0.33);
    const x = radius * Math.cos(angle);
    const z = radius * Math.sin(angle);
    positions[3 * i] = bulge ? x * 0.29 : x;
    positions[3 * i + 1] = bell() * (bulge ? 0.105 * radius : 0.025 + radius * 0.018);
    positions[3 * i + 2] = bulge ? z * 0.115 : z;
    const warm = bulge || rand() > radius + 0.17;
    const light = (0.36 + 0.76 * rand() ** 3) * (bulge ? 0.76 : 1 - 0.38 * radius);
    colors[3 * i] = light * (warm ? 1 : 0.51);
    colors[3 * i + 1] = light * (warm ? 0.73 : 0.76);
    colors[3 * i + 2] = light * (warm ? 0.47 : 1);
    sizes[i] = 1.35 + rand() ** 3 * 2.2 + (i % 113 === 0 ? 1.8 : 0);
  }
  return pointField(positions, colors, sizes);
}

export function buildNeighbourhood(lite: boolean) {
  const group = new THREE.Group();
  const disc = stellarDisc(lite ? 18500 : 54000, 19);
  disc.points.rotation.set(0.19, 0.4, -0.27);
  group.add(disc.points);

  // McConnachie et al. 2005. RA, Dec (degrees) and distance (kpc).
  const neighbours = [
    [10.685, 41.269, 785],
    [23.462, 30.66, 809],
  ].map(([ra, dec, d], i) => {
    const galaxy = stellarDisc(lite ? 1100 : 2600, 37 + i);
    const longitude = THREE.MathUtils.degToRad(ra - 185);
    const latitude = THREE.MathUtils.degToRad(dec);
    const offset = new THREE.Vector3().setFromSphericalCoords(
      d / 1000,
      Math.PI / 2 - latitude,
      Math.PI - longitude,
    );
    galaxy.points.rotation.set(0.75 + i, 0.2, 0.9 - i);
    group.add(galaxy.points);
    return { galaxy, offset };
  });
  return {
    group,
    update(ly: number, distance: number, ratio: number) {
      const log = Math.log10(ly);
      const galaxy = fade(log, 2.85, 4.5) * (1 - fade(log, 7.35, 8.7));
      const local = fade(log, 5.65, 6.57) * (1 - fade(log, 7.36, 8.45));
      disc.show(
        distance * 0.235 * (50000 / ly) ** 0.37,
        (galaxy * 0.77) / (1 + Math.max(0, log - 4.7) ** 2 * 2.4),
        ratio,
      );
      const unit = distance * 0.4 * (1e7 / ly) ** 0.38;
      for (let i = 0; i < neighbours.length; i++) {
        const { galaxy: neighbour, offset } = neighbours[i];
        neighbour.points.position.copy(offset).multiplyScalar(unit);
        neighbour.show(
          unit * (i ? 0.05 : 0.093),
          (local * 0.29) / (1 + Math.max(0, log - 7) ** 2 * 4),
          ratio,
        );
      }
    },
    dispose() {
      disc.dispose();
      for (const { galaxy } of neighbours) galaxy.dispose();
    },
  };
}
