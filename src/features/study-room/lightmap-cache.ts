import type { RoomPhase } from './day-cycle';

export type MapKey = 'noon' | 'sunset' | 'night' | 'noon_closed';

export function visibleMaps(phase: RoomPhase, closed: boolean): MapKey[] {
  if (phase === 'night') return ['night'];
  if (closed) return ['noon_closed'];
  return [phase === 'day' ? 'noon' : 'sunset'];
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
