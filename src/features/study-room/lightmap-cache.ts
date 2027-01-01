import { getLightmapBlend, type LightmapKey } from './lighting';

export type MapKey = LightmapKey | 'noon_closed';

export function visibleMaps(hour: number, closed: boolean) {
  const { primary, secondary, mix } = getLightmapBlend(hour);
  const keys: MapKey[] = [];
  if (mix < 1) keys.push(primary);
  if (mix > 0) keys.push(secondary);
  if (closed) keys.push('noon_closed');
  return keys;
}

/** Only completed textures persist. A miss or failure can be requested again. */
export function createLightmapCache<T>(load: (key: MapKey) => Promise<T | null>) {
  const loaded: Partial<Record<MapKey, T>> = {};
  const pending = new Map<MapKey, Promise<T | null>>();
  function request(key: MapKey) {
    if (loaded[key]) return Promise.resolve(loaded[key]);
    const task = pending.get(key);
    if (task) return task;
    const next = load(key)
      .then((value) => {
        if (value) loaded[key] = value;
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, next);
    return next;
  }

  return { loaded, request };
}
