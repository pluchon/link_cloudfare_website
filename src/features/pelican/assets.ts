import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import pelicanAssets from './pelican-assets.json';
import { isZoneSlug, type Vec3Tuple, type ZoneSlug } from './spline-schema';

export type PelicanAssetFilename =
  | 'route_splines.json'
  | 'instances.json'
  | 'island_terrain.glb'
  | 'pelican_props.glb'
  | 'pelican_riders.glb'
  | 'pelican_items.glb'
  | 'pelican_fauna.glb';

export interface PropInstanceRecord {
  readonly pos: Vec3Tuple;
  readonly rotY: number;
  readonly scale: number;
  readonly zone: ZoneSlug;
}

export interface PropInstancesData {
  readonly version: 1;
  readonly props: Readonly<Record<string, readonly PropInstanceRecord[]>>;
}

export interface PelicanGltfLoaderBundle {
  readonly loader: GLTFLoader;
  readonly draco: DRACOLoader;
  dispose(): void;
}

export class PropInstancesValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PropInstancesValidationError';
  }
}

const MANIFEST: Readonly<Record<string, string>> = pelicanAssets;
const DRACO_DECODER_PATH = '/room/draco/';

/**
 * Resolve a Pelican 3D island asset URL:
 * - In local `astro dev`, serves directly from `/__pelican_dev/<filename>` (avoiding OSS hotlink checks).
 * - In production builds, resolves to the OSS URL from `pelican-assets.json` (with dev fallback if unset).
 */
export function pelicanAssetUrl(filename: PelicanAssetFilename | (string & {})): string {
  if (import.meta.env.DEV) {
    return `/__pelican_dev/${filename}`;
  }
  const ossUrl = MANIFEST[filename];
  if (typeof ossUrl === 'string' && ossUrl.length > 0) {
    return ossUrl;
  }
  return `/__pelican_dev/${filename}`;
}

/**
 * Create a GLTFLoader preconfigured with the site's local WASM DRACOLoader (`/room/draco/`).
 * Call `dispose()` once all initial GLB assets are loaded or when tearing down the scene.
 */
export function createPelicanGltfLoader(): PelicanGltfLoaderBundle {
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_DECODER_PATH);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  return {
    loader,
    draco,
    dispose() {
      draco.dispose();
    },
  };
}

function failInstances(path: string, reason: string): never {
  throw new PropInstancesValidationError(`Invalid instances.json at "${path}": ${reason}`);
}

function asFinite(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    failInstances(path, 'expected finite number');
  }
  return value;
}

/**
 * Validate and normalize `instances.json` emitted by `scripts/pelican-blender/pelican_pkg/scatter.py`.
 */
export function parsePropInstances(raw: unknown): PropInstancesData {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    failInstances('root', 'expected plain object');
  }
  const root = raw as Record<string, unknown>;
  if (root.version !== 1) {
    failInstances('version', `expected 1, got ${String(root.version)}`);
  }
  if (typeof root.props !== 'object' || root.props === null || Array.isArray(root.props)) {
    failInstances('props', 'expected map of propKind -> instance array');
  }

  const rawProps = root.props as Record<string, unknown>;
  const props: Record<string, PropInstanceRecord[]> = {};

  for (const [propKind, list] of Object.entries(rawProps)) {
    if (!Array.isArray(list)) {
      failInstances(`props.${propKind}`, 'expected array');
    }
    const parsed: PropInstanceRecord[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const path = `props.${propKind}[${i}]`;
      const item = list[i];
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        failInstances(path, 'expected plain object');
      }
      const obj = item as Record<string, unknown>;
      if (!Array.isArray(obj.pos) || obj.pos.length !== 3) {
        failInstances(`${path}.pos`, 'expected [x, y, z] tuple');
      }
      const pos: Vec3Tuple = [
        asFinite(obj.pos[0], `${path}.pos[0]`),
        asFinite(obj.pos[1], `${path}.pos[1]`),
        asFinite(obj.pos[2], `${path}.pos[2]`),
      ];
      const rotY = asFinite(obj.rotY, `${path}.rotY`);
      const scale = asFinite(obj.scale, `${path}.scale`);
      if (scale <= 0) {
        failInstances(`${path}.scale`, `expected positive scale, got ${scale}`);
      }
      if (!isZoneSlug(obj.zone)) {
        failInstances(`${path}.zone`, `unknown zone slug "${String(obj.zone)}"`);
      }
      parsed.push({ pos, rotY, scale, zone: obj.zone });
    }
    props[propKind] = parsed;
  }

  return { version: 1, props };
}
