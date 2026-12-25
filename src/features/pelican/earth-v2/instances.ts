import { isZoneSlug, type Vec3Tuple, type ZoneSlug } from './spline-schema';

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

export class PropInstancesValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PropInstancesValidationError';
  }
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
 * Validate and normalize `instances.json` from the v2 island export.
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
