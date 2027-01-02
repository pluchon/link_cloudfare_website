import { Group, Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { orbitFrame, orbitPosition, placeProbe } from './orbits';
import { PROBE_ORBITS } from './probes';

it.each(PROBE_ORBITS)('keeps the selected probe on its $a Rs orbit while following', (orbit) => {
  const group = new Group();
  const frame = orbitFrame(orbit);
  const probe = { group, frame, orbit };
  const station = new Vector3(0, 0, 45);
  const start = new Quaternion();
  placeProbe(probe, 2, 0.016, station, start, 0);
  expect(group.quaternion.angleTo(start)).toBeCloseTo(0);
  const first = group.position.clone();
  const forward = new Vector3(0, 0, 1);
  for (const t of [5, 10, 40, 80]) {
    placeProbe(probe, t, 0.016, station, start, 1);
    expect(group.position.distanceTo(first)).toBeGreaterThan(0.1);
    expect(group.position.equals(orbitPosition(orbit, frame, t, new Vector3()))).toBe(true);
    expect(forward.clone().applyQuaternion(group.quaternion).angleTo(group.position)).toBeCloseTo(
      0.92,
    );
  }
  placeProbe(probe, 80.016, 0.016, station, null, 1);
  expect(group.position.equals(orbitPosition(orbit, frame, 80.016, new Vector3()))).toBe(true);
});
