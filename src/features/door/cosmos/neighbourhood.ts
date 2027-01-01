import { mulberry32 } from '@shared/utils/prng';
import * as THREE from 'three';
import { pointField } from './point-field';

const fade = THREE.MathUtils.smoothstep;

// Artistic stellar populations. Survey galaxies are loaded separately from DR17.
function stellarDisc(count: number, seed: number, nucleus = false) {
  const rand = mulberry32(seed);
  const bell = () => rand() + rand() + rand() - 1.5;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const bulge = nucleus || i < count * 0.21;
    const radius = bulge ? rand() ** 1.45 : 0.085 + rand() ** 1.45 * 0.915;
    const phase = Math.log(radius + 0.06) * 4.3 + (i % 4) * Math.PI * 0.5;
    const angle = bulge ? rand() * Math.PI * 2 : phase + bell() * (i % 3 ? 0.22 : 1.6);
    const x = radius * Math.cos(angle);
    const z = radius * Math.sin(angle);
    positions[3 * i] = bulge && !nucleus ? x * 0.32 : x;
    positions[3 * i + 1] =
      bell() * (nucleus ? radius : bulge ? 0.13 * radius : 0.038 + radius * 0.025);
    positions[3 * i + 2] = bulge && !nucleus ? z * 0.115 : z;
    const warm = bulge || rand() > radius + 0.17;
    const light = (0.29 + 0.7 * rand() ** 3) * (bulge ? 0.65 : 1 - 0.5 * radius);
    colors[3 * i] = light * (warm ? 1 : 0.51);
    colors[3 * i + 1] = light * (warm ? 0.73 : 0.76);
    colors[3 * i + 2] = light * (warm ? 0.47 : 1);
    sizes[i] = i % 14 === 0 ? 7 + rand() * 11 : 1.4 + rand() ** 3 * 3;
  }
  return pointField(positions, colors, sizes);
}

export function buildNeighbourhood(lite: boolean) {
  const group = new THREE.Group();
  const cluster = stellarDisc(lite ? 1700 : 4100, 8, true);
  const disc = stellarDisc(lite ? 9500 : 23000, 19);
  disc.points.rotation.set(0.19, 0.4, -0.27);
  group.add(cluster.points, disc.points);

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
      const near = fade(log, -1.9, -0.25) * (1 - fade(log, 2, 4.3));
      const galaxy = fade(log, 1.65, 4.1) * (1 - fade(log, 7.35, 8.7));
      const local = fade(log, 5.65, 6.57) * (1 - fade(log, 7.36, 8.45));
      cluster.show(distance * 0.18 * (1 / ly) ** 0.19, near * 0.57, ratio);
      disc.show(
        distance * 0.235 * (50000 / ly) ** 0.37,
        (galaxy * 0.51) / (1 + Math.max(0, log - 4.7) ** 2 * 2.4),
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
      cluster.dispose();
      disc.dispose();
      for (const { galaxy } of neighbours) galaxy.dispose();
    },
  };
}
