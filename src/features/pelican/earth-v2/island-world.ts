import { mulberry32 } from '@shared/utils/prng';
import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { createPelicanGltfLoader, type PelicanAssetFilename, pelicanAssetUrl } from '../assets';
import { Companion } from '../gameplay/companion';
import type { FishForm, PropKind, TokenKind } from '../gameplay/prop-types';
import {
  buildBird,
  buildBolt,
  buildChili,
  buildFish,
  buildMagnet,
  buildObstacle,
  buildPad,
  buildProp,
  buildRing,
  buildRocket,
  buildSpring,
  buildToken,
  type FlockKind,
} from '../gameplay/props';
import AIR_FRAGMENT from '../shaders/air.frag.glsl?raw';
import AIR_VERTEX from '../shaders/air.vert.glsl?raw';
import SKY_FRAGMENT from '../shaders/sky.frag.glsl?raw';
import SKY_VERTEX from '../shaders/sky.vert.glsl?raw';
import STAR_FRAGMENT from '../shaders/star.frag.glsl?raw';
import STAR_VERTEX from '../shaders/star.vert.glsl?raw';
import {
  type BlendedClimate,
  blendClimate,
  CLIMATE_PROFILES,
  type CompanionKind,
  type PaveKind,
} from './climate-profiles';
import type { PropInstancesData } from './instances';
import { paveTexture } from './pave';
import type { SplineFrame, SplineGraph } from './spline-graph';
import { isZoneSlug, type ZoneSlug } from './spline-schema';

export interface ZoneTokenMeta {
  readonly slug: ZoneSlug;
  readonly kind: TokenKind;
  readonly name: string;
}

export interface AtmosphereMood {
  readonly sunDir: THREE.Vector3;
  readonly sunColor: THREE.Color;
  readonly shadeColor: THREE.Color;
  readonly lightColor: THREE.Color;
  readonly rays: number;
  readonly vignette: number;
  readonly saturation: number;
}

export interface PickupEvents {
  readonly fish: number;
  readonly goldFish: number;
  readonly rings: number;
  readonly bolts: number;
  readonly chilis: number;
  readonly rockets: number;
  readonly magnets: number;
  readonly tokens: readonly ZoneTokenMeta[];
  readonly padHit: boolean;
  readonly springHit: boolean;
  /** Signed lateral push direction (+1 right / -1 left) if a road barricade was bumped, else 0. */
  readonly obstacleSide: number;
}

interface FishSpec {
  readonly form: FishForm;
  readonly body: number;
  readonly fin: number;
  readonly glow: boolean;
}

export const COLLECTIBLE_RESPAWN_DELAY_SEC = 20;
export const COLLECTIBLE_RESPAWN_DIST_M = 150;
const COLLECTIBLE_RESPAWN_DIST_SQ = COLLECTIBLE_RESPAWN_DIST_M * COLLECTIBLE_RESPAWN_DIST_M;

/**
 * Pure check for progressive behind-rider collectible respawn on closed loops (Lap 2+):
 * an item only respawns on closed tracks after enough time has elapsed AND the rider is far away
 * in XZ so items never pop back into view nearby.
 */
export function shouldRespawnClosedLoopItem(
  isClosedLoop: boolean,
  collectedAt: number,
  nowSec: number,
  itemX: number,
  itemZ: number,
  riderX: number,
  riderZ: number,
): boolean {
  if (!isClosedLoop || collectedAt < 0) return false;
  if (nowSec - collectedAt < COLLECTIBLE_RESPAWN_DELAY_SEC) return false;
  const dx = itemX - riderX;
  const dz = itemZ - riderZ;
  return dx * dx + dz * dz >= COLLECTIBLE_RESPAWN_DIST_SQ;
}

interface FishItem {
  readonly basePos: THREE.Vector3;
  readonly pos: THREE.Vector3;
  readonly phase: number;
  readonly gold: boolean;
  readonly batchKey: string;
  readonly instanceIndex: number;
  magnetized: boolean;
  collected: boolean;
  collectedAt: number;
  pop: number;
}

type PowerupKind = 'bolt' | 'chili' | 'rocket' | 'magnet';

interface PowerupItem {
  readonly kind: PowerupKind;
  readonly pos: THREE.Vector3;
  readonly mesh: THREE.Mesh;
  readonly phase: number;
  baseScale: number;
  collected: boolean;
  collectedAt: number;
  pop: number;
}

interface RingItem {
  readonly pos: THREE.Vector3;
  readonly yaw: number;
  readonly pitch: number;
  readonly phase: number;
  readonly mesh: THREE.Mesh;
  collected: boolean;
  collectedAt: number;
  pop: number;
}

interface TokenItem {
  readonly meta: ZoneTokenMeta;
  readonly pos: THREE.Vector3;
  readonly mesh: THREE.Mesh;
  collected: boolean;
  pop: number;
}

interface PadItem {
  readonly pos: THREE.Vector3;
  readonly radiusSq: number;
  cooldown: number;
}

interface SpringItem {
  readonly pos: THREE.Vector3;
  readonly radiusSq: number;
  cooldown: number;
}

interface ObstacleItem {
  readonly homePos: THREE.Vector3;
  readonly homeQuat: THREE.Quaternion;
  readonly homeYaw: number;
  readonly group: THREE.Group;
  readonly vel: THREE.Vector3;
  readonly groundY: number;
  hit: boolean;
  hitAt: number;
  settled: boolean;
  topplePitch: number;
  topplePitchVel: number;
  yawSpin: number;
  yawSpinVel: number;
}

interface BirdAgent {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
  readonly phase: number;
  readonly back: number;
  readonly side: number;
  readonly beat: number;
}

interface FlockSpec {
  readonly count: readonly [number, number];
  readonly radius: number;
  readonly speed: number;
  readonly flap: number;
  readonly glide: number;
  readonly gap: number;
  readonly wave: number;
  readonly circle: boolean;
}

interface FlockGroup {
  readonly spec: FlockSpec;
  readonly bodies: THREE.InstancedMesh;
  readonly wings: THREE.InstancedMesh;
  readonly birds: readonly BirdAgent[];
}

type FaunaKind = 'deer' | 'flamingo' | 'heron' | 'penguin' | 'camel' | 'sheep';

interface FaunaActor {
  readonly kind: FaunaKind;
  readonly root: THREE.Object3D;
  readonly head: THREE.Object3D | null;
  readonly wingL: THREE.Object3D | null;
  readonly wingR: THREE.Object3D | null;
  readonly baseY: number;
  readonly baseRotY: number;
  readonly phase: number;
  readonly rate: number;
}

const ZONE_TOKENS: Readonly<Record<ZoneSlug, { readonly kind: TokenKind; readonly name: string }>> =
  {
    beach: { kind: 'shell', name: '贝壳' },
    flower: { kind: 'sunflower', name: '向日葵' },
    sakura: { kind: 'blossom', name: '樱花' },
    balloon: { kind: 'balloon', name: '小气球' },
    pine: { kind: 'pinecone', name: '松果' },
    creek: { kind: 'lotus', name: '莲花' },
    autumn: { kind: 'maple', name: '枫叶' },
    desert: { kind: 'turquoise', name: '绿松石' },
    palm: { kind: 'coconut', name: '椰子' },
    lighthouse: { kind: 'starfish', name: '海星' },
    neon: { kind: 'note', name: '音符' },
    cave: { kind: 'crystal', name: '紫水晶' },
    aurora: { kind: 'snowflake', name: '雪花' },
    dawn: { kind: 'icegem', name: '冰晶' },
    cloudbridge: { kind: 'cloud', name: '云朵' },
    canyon: { kind: 'feather', name: '鹰羽' },
  };

const ZONE_FISH: Readonly<Record<ZoneSlug, FishSpec>> = {
  beach: { form: 'plain', body: 0xf2933a, fin: 0xfbc46a, glow: false },
  flower: { form: 'round', body: 0xf7b84a, fin: 0xfde27a, glow: false },
  sakura: { form: 'tall', body: 0xf58fb2, fin: 0xfde3ec, glow: false },
  balloon: { form: 'round', body: 0xff6f61, fin: 0xfdf3e0, glow: false },
  pine: { form: 'long', body: 0x7fae6a, fin: 0xc9d99a, glow: false },
  creek: { form: 'tall', body: 0xfdfaf2, fin: 0xe5604a, glow: false },
  autumn: { form: 'plain', body: 0xe5632e, fin: 0xf2b550, glow: false },
  desert: { form: 'long', body: 0xd99a58, fin: 0xf8e6c4, glow: false },
  palm: { form: 'tall', body: 0xff8a5c, fin: 0xffd08a, glow: false },
  lighthouse: { form: 'round', body: 0x8fd8ff, fin: 0xe6f8ff, glow: true },
  neon: { form: 'long', body: 0xff6fb5, fin: 0x8ee6ff, glow: true },
  cave: { form: 'round', body: 0xb48cff, fin: 0xe6d8ff, glow: true },
  aurora: { form: 'plain', body: 0xa8e4ff, fin: 0xf2fbff, glow: true },
  dawn: { form: 'tall', body: 0xbfd4ff, fin: 0xfdf6ea, glow: false },
  cloudbridge: { form: 'long', body: 0x7fc8f0, fin: 0xeaf6ff, glow: false },
  canyon: { form: 'long', body: 0x6fb4a0, fin: 0xdff4e6, glow: false },
};

const FLOCK_SPECS: Readonly<Record<FlockKind, FlockSpec>> = {
  gulls: {
    count: [3, 5],
    radius: 28,
    speed: 9,
    flap: 6,
    glide: 0.45,
    gap: 3.2,
    wave: 2.5,
    circle: false,
  },
  birds: {
    count: [4, 7],
    radius: 34,
    speed: 12,
    flap: 9,
    glide: 0.2,
    gap: 2.6,
    wave: 3,
    circle: false,
  },
  eagles: {
    count: [1, 2],
    radius: 24,
    speed: 7.5,
    flap: 4,
    glide: 0.8,
    gap: 14,
    wave: 2,
    circle: true,
  },
  bats: {
    count: [3, 5],
    radius: 4.2,
    speed: 6.5,
    flap: 16,
    glide: 0,
    gap: 1.5,
    wave: 0.6,
    circle: false,
  },
};

interface ZoneLandmarkSpec {
  readonly kind: PropKind;
  readonly count: number;
  readonly side?: -1 | 1;
  readonly offset: number;
  readonly scale: number;
  readonly faceRoad?: boolean;
  readonly seaLevel?: boolean;
  readonly liftY?: number;
}

const ZONE_LANDMARKS: Readonly<Partial<Record<ZoneSlug, readonly ZoneLandmarkSpec[]>>> = {
  beach: [
    { kind: 'parasol', count: 5, side: -1, offset: 9.5, scale: 1.15 },
    { kind: 'surfboard', count: 4, side: -1, offset: 8.2, scale: 1.1 },
    { kind: 'sailboat', count: 4, side: -1, offset: 48, scale: 2.1, seaLevel: true },
  ],
  flower: [
    { kind: 'flowerPink', count: 8, offset: 8.5, scale: 1.35 },
    { kind: 'flowerYellow', count: 8, offset: 10.5, scale: 1.35 },
    { kind: 'flowerBlue', count: 5, offset: 12.5, scale: 1.25 },
  ],
  sakura: [{ kind: 'stoneLantern', count: 7, offset: 6.8, scale: 1.05, faceRoad: true }],
  balloon: [{ kind: 'kite', count: 4, offset: 14, scale: 1.3, liftY: 16 }],
  pine: [{ kind: 'mushroom', count: 7, offset: 7.4, scale: 1.15 }],
  creek: [
    { kind: 'lotus', count: 7, side: -1, offset: 16, scale: 1.35, liftY: -2.2 },
    { kind: 'lotusBloom', count: 6, side: -1, offset: 18, scale: 1.25, liftY: -2.2 },
    { kind: 'reeds', count: 7, side: -1, offset: 11.5, scale: 1.25, liftY: -1.6 },
  ],
  autumn: [
    { kind: 'hay', count: 5, offset: 9.2, scale: 1.15 },
    { kind: 'pumpkin', count: 6, offset: 7.5, scale: 1.15 },
  ],
  palm: [{ kind: 'sailboat', count: 3, side: -1, offset: 44, scale: 1.9, seaLevel: true }],
  lighthouse: [
    { kind: 'lanternFloat', count: 8, side: -1, offset: 24, scale: 1.25, seaLevel: true },
    { kind: 'sailboatLit', count: 3, side: -1, offset: 48, scale: 1.9, seaLevel: true },
  ],
  neon: [
    { kind: 'lanternFloat', count: 12, side: -1, offset: 22, scale: 1.25, seaLevel: true },
    { kind: 'lanternFloat', count: 8, side: 1, offset: 26, scale: 1.15, seaLevel: true },
    { kind: 'sailboatLit', count: 3, side: -1, offset: 46, scale: 1.85, seaLevel: true },
  ],
  cave: [{ kind: 'shroomGlow', count: 9, offset: 6.4, scale: 1.15 }],
  dawn: [
    { kind: 'flagRed', count: 7, side: -1, offset: 5.8, scale: 1.0, faceRoad: true },
    { kind: 'flagBlue', count: 7, side: 1, offset: 5.8, scale: 1.0, faceRoad: true },
  ],
  cloudbridge: [{ kind: 'stoneLantern', count: 6, offset: 5.2, scale: 0.95, faceRoad: true }],
};

const MIST_LAYERS: ReadonlyArray<readonly [number, number, number]> = [
  [5, 0.34, 5],
  [12, 0.28, 7],
  [20, 0.24, 9],
  [28, 0.19, 11],
];

const AIR_COUNT = 320;
const AIR_BOX: readonly [number, number, number] = [64, 24, 64];
const SHADOW_REACH = 72;
const FISH_REACH_SQ = 2.6 * 2.6;
const MAGNET_RADIUS_SQ = 13.5 * 13.5;
const MAGNET_PICK_REACH_SQ = 2.95 * 2.95;
const POWERUP_POSE: Readonly<Record<PowerupKind, readonly [pitchX: number, tiltZ: number]>> = {
  rocket: [0.14, -0.58],
  chili: [0.1, -0.26],
  bolt: [0.08, -0.2],
  magnet: [0.1, 0.18],
};
const POWERUP_REACH_SQ = 2.7 * 2.7;
const RING_REACH_SQ = 3.4 * 3.4;
const TOKEN_REACH_SQ = 2.9 * 2.9;
const OBSTACLE_REACH_SQ = 2.1 * 2.1;
const BLOCK_GRAVITY = 19;
const BLOCK_BOUNCE = 0.28;

function smooth(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\.\d+$/, '');
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.Line) {
      node.geometry.dispose();
      const mat = node.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat.dispose();
      }
    }
  });
}

function createSoftDiscTexture(rgbaInner: string, rgbaOuter: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Parse inner & outer CSS rgba() stops and interpolate smoothly with Gaussian optical falloff
    const parseRgba = (css: string): [number, number, number, number] => {
      const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(
        css,
      );
      if (!m) return [255, 255, 255, 1];
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    };
    const [r0, g0, b0, a0] = parseRgba(rgbaInner);
    const [r1, g1, b1, a1] = parseRgba(rgbaOuter);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = (size - 1) * 0.5;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const nx = (x - half) / half;
        const ny = (y - half) / half;
        const r2 = nx * nx + ny * ny;
        const idx = (y * size + x) * 4;
        if (r2 >= 1) {
          data[idx + 3] = 0;
          continue;
        }
        const r = Math.sqrt(r2);
        const t = Math.min(1, r * 1.15);
        const edge = 1 - r2;
        const g = Math.exp(-r2 * 5.8) * edge * edge;
        const alphaBase = (a0 * (1 - t) + a1 * t) * g;
        const dither = (((x * 0.06711056 + y * 0.00583715) * 52.9829189) % 1) - 0.5;
        data[idx] = Math.round(r0 + (r1 - r0) * t);
        data[idx + 1] = Math.round(g0 + (g1 - g0) * t);
        data[idx + 2] = Math.round(b0 + (b1 - b0) * t);
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alphaBase * 255 + dither)));
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMistTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = mulberry32(20261113);
    for (let i = 0; i < 42; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 24 + rng() * 44;
      const alpha = 0.16 + rng() * 0.26;
      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          const glow = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
          glow.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(3)})`);
          glow.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = glow;
          ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

interface RoadBoundaryBlend {
  readonly prevPave: PaveKind;
  readonly prevHex: number;
  readonly nextPave: PaveKind;
  readonly nextHex: number;
  readonly startV: number;
  readonly endV: number;
  readonly fadeV: number;
}

/**
 * Create a road material that composites `pave.ts`'s seamless 16m x 8m procedural texture
 * onto Blender's standard glTF UV channel (`Road_<slug>`), with organic feathered cross-fade
 * across adjacent zone boundaries so road surfaces NEVER cut with a sharp seam!
 */
function createPaveRoadMaterial(
  pave: PaveKind,
  baseHex: number,
  boundary?: RoadBoundaryBlend,
): THREE.MeshStandardMaterial {
  const map = paveTexture(pave);
  const emissiveBoost = pave === 'neon' ? 0.92 : pave === 'crystal' ? 0.38 : 0;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: pave === 'neon' ? 0.28 : pave === 'ice' ? 0.42 : 0.88,
    metalness: pave === 'neon' ? 0.16 : 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const currBaseCol = new THREE.Color(baseHex);
  const prevMap = boundary ? paveTexture(boundary.prevPave) : map;
  const nextMap = boundary ? paveTexture(boundary.nextPave) : map;
  const prevBaseCol = new THREE.Color(boundary ? boundary.prevHex : baseHex);
  const nextBaseCol = new THREE.Color(boundary ? boundary.nextHex : baseHex);
  const prevGlow =
    boundary?.prevPave === 'neon' ? 0.92 : boundary?.prevPave === 'crystal' ? 0.38 : 0;
  const nextGlow =
    boundary?.nextPave === 'neon' ? 0.92 : boundary?.nextPave === 'crystal' ? 0.38 : 0;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaveTex = { value: map };
    shader.uniforms.uCurrBase = { value: currBaseCol };
    shader.uniforms.uPaveGlow = { value: emissiveBoost };
    shader.uniforms.uPrevTex = { value: prevMap };
    shader.uniforms.uPrevBase = { value: prevBaseCol };
    shader.uniforms.uPrevGlow = { value: prevGlow };
    shader.uniforms.uNextTex = { value: nextMap };
    shader.uniforms.uNextBase = { value: nextBaseCol };
    shader.uniforms.uNextGlow = { value: nextGlow };
    shader.uniforms.uStartV = { value: boundary ? boundary.startV : -1e6 };
    shader.uniforms.uEndV = { value: boundary ? boundary.endV : 1e6 };
    shader.uniforms.uFadeV = { value: boundary ? boundary.fadeV : 2.6 };
    shader.vertexShader =
      'varying vec2 vRoadPaveUv;\nvarying vec2 vRoadWorldXZ;\n' +
      shader.vertexShader
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vRoadPaveUv = uv;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\n  vRoadWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
        );
    shader.fragmentShader =
      `uniform sampler2D uPaveTex;
uniform vec3 uCurrBase;
uniform float uPaveGlow;
uniform sampler2D uPrevTex;
uniform vec3 uPrevBase;
uniform float uPrevGlow;
uniform sampler2D uNextTex;
uniform vec3 uNextBase;
uniform float uNextGlow;
uniform float uStartV;
uniform float uEndV;
uniform float uFadeV;
varying vec2 vRoadPaveUv;
varying vec2 vRoadWorldXZ;

float roadHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float roadValNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(roadHash2(i), roadHash2(i + vec2(1.0, 0.0)), u.x),
    mix(roadHash2(i + vec2(0.0, 1.0)), roadHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
// World-XZ interlocking organic + blocky patch pattern (identical across both sides of any zone seam!)
float roadInterlockPattern(vec2 xz) {
  vec2 warp = vec2(roadValNoise(xz * 0.24), roadValNoise(xz * 0.24 + vec2(17.3, -9.1))) - 0.5;
  vec2 blockCell = floor((xz + warp * 1.15) * 0.78);
  float blockTile = roadHash2(blockCell);
  float mediumPatch = roadValNoise(xz * 0.42 + warp * 0.65);
  float fineGrit = roadHash2(floor(xz * 2.6));
  return clamp(blockTile * 0.52 + mediumPatch * 0.28 + fineGrit * 0.20, 0.0, 1.0);
}
` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  // Recover exact Blender arc-length V (glTF 2.0 exporter flips V -> 1.0 - v_blender!)
  float roadV = 1.0 - vRoadPaveUv.y;
  vec2 paveSampleUv = vec2(vRoadPaveUv.x, roadV);
  vec4 roadPave = texture2D(uPaveTex, paveSampleUv);
  vec3 roadCurrCol = mix(uCurrBase, roadPave.rgb, roadPave.a);
  float seamSpanV = max(uFadeV, 0.5);
  float dStartV = max(0.0, roadV - uStartV);
  float dEndV = max(0.0, uEndV - roadV);
  float pattern = roadInterlockPattern(vRoadWorldXZ);
  // Seamless Minecraft-like patchy interpenetration across +-uFadeV (parity-matched 50/50 at d==0!)
  float probPrev = 0.5 * (1.0 - clamp(dStartV / seamSpanV, 0.0, 1.0));
  float probNext = 0.5 * (1.0 - clamp(dEndV / seamSpanV, 0.0, 1.0));
  float invPattern = 1.0 - pattern;
  float roadWPrev = (dStartV < seamSpanV) ? smoothstep(invPattern - 0.14, invPattern + 0.14, probPrev) : 0.0;
  float roadWNext = (dEndV < seamSpanV) ? smoothstep(pattern - 0.14, pattern + 0.14, probNext) : 0.0;
  vec3 roadFinalCol = roadCurrCol;
  float roadFinalGlow = roadPave.a * uPaveGlow;
  vec3 roadGlowTint = roadPave.rgb;
  if (roadWPrev > 0.002) {
    vec4 prevSample = texture2D(uPrevTex, paveSampleUv);
    vec3 prevCol = mix(uPrevBase, prevSample.rgb, prevSample.a);
    roadFinalCol = mix(roadFinalCol, prevCol, roadWPrev);
    roadFinalGlow = mix(roadFinalGlow, prevSample.a * uPrevGlow, roadWPrev);
    roadGlowTint = mix(roadGlowTint, prevSample.rgb, roadWPrev);
  }
  if (roadWNext > 0.002) {
    vec4 nextSample = texture2D(uNextTex, paveSampleUv);
    vec3 nextCol = mix(uNextBase, nextSample.rgb, nextSample.a);
    roadFinalCol = mix(roadFinalCol, nextCol, roadWNext);
    roadFinalGlow = mix(roadFinalGlow, nextSample.a * uNextGlow, roadWNext);
    roadGlowTint = mix(roadGlowTint, nextSample.rgb, roadWNext);
  }
  diffuseColor.rgb = roadFinalCol;`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
  float roadLightPeak = max(roadGlowTint.r, max(roadGlowTint.g, roadGlowTint.b));
  float roadLightAccent = smoothstep(0.26, 0.72, roadLightPeak);
  totalEmissiveRadiance += roadGlowTint * roadFinalGlow * (0.22 + 0.95 * roadLightAccent);`,
        );
  };
  const bKey = boundary ? `${boundary.prevPave}-${boundary.nextPave}` : 'none';
  material.customProgramCacheKey = () => `pelican-road-pave-blend-v4-${pave}-${bKey}`;
  return material;
}

/**
 * Sky-lit material for airborne bird flocks & companions so undersides catch warm sky-bounce
 * and never crush into harsh black silhouettes against bright skies.
 */
function createSkyBirdMaterial(): {
  readonly material: THREE.MeshStandardMaterial;
  readonly skyFillUniform: THREE.IUniform<THREE.Color>;
} {
  const skyFillUniform: THREE.IUniform<THREE.Color> = { value: new THREE.Color(0xcce6ff) };
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSkyFill = skyFillUniform;
    shader.vertexShader =
      'varying float vBirdWorldNormalY;\n' +
      shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n#ifdef USE_INSTANCING\n  vec3 birdWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);\n#else\n  vec3 birdWorldN = normalize(mat3(modelMatrix) * objectNormal);\n#endif\n  vBirdWorldNormalY = birdWorldN.y;',
      );
    shader.fragmentShader =
      'uniform vec3 uSkyFill;\nvarying float vBirdWorldNormalY;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  float underFill = 0.14 + 0.12 * max(0.0, -vBirdWorldNormalY);\n  totalEmissiveRadiance += diffuseColor.rgb * uSkyFill * 0.56 + uSkyFill * underFill;',
      );
  };
  material.customProgramCacheKey = () => 'pelican-sky-bird-v1';
  return { material, skyFillUniform };
}

/**
 * Tactile satin-matte collectible material (`roughness: 0.58`) with subtle vertex-color self-lift
 * so faceted power-ups & fish read crisply across sunlit and twilight biomes.
 */
function createSculptedItemMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.06,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.16;',
    );
  };
  material.customProgramCacheKey = () => 'pelican-sculpted-item-v1';
  return material;
}

function normalizeHue(color: THREE.Color): THREE.Color {
  const lum = Math.max(0.05, color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722);
  return color.multiplyScalar(1 / lum);
}

export class IslandWorld {
  readonly group = new THREE.Group();
  readonly graph: SplineGraph;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly fog: THREE.Fog;
  readonly lamp: THREE.PointLight;
  readonly mood: AtmosphereMood;

  private readonly scene: THREE.Scene;
  private readonly collisionMeshes: THREE.Object3D[] = [];
  private readonly ownedDisposables: Array<{ dispose(): void }> = [];
  private readonly terrainRoots: THREE.Object3D[] = [];
  private readonly instancedBatches: THREE.InstancedMesh[] = [];
  private readonly waterMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly crystalMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly crystalTimeUniform: THREE.IUniform<number> = { value: 0 };

  private readonly litMat: THREE.MeshStandardMaterial;
  private readonly birdMat: THREE.MeshStandardMaterial;
  private readonly birdSkyFillUniform: THREE.IUniform<THREE.Color>;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly contactShadow: THREE.Mesh;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;

  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    uTop: THREE.IUniform<THREE.Color>;
    uMid: THREE.IUniform<THREE.Color>;
    uLow: THREE.IUniform<THREE.Color>;
    uSun: THREE.IUniform<THREE.Color>;
    uSunDir: THREE.IUniform<THREE.Vector3>;
    uSunSize: THREE.IUniform<number>;
    uAurora: THREE.IUniform<number>;
    uStars: THREE.IUniform<number>;
    uTime: THREE.IUniform<number>;
  };

  private readonly stars: THREE.Points;
  private readonly starUniforms: {
    uTime: THREE.IUniform<number>;
    uOpacity: THREE.IUniform<number>;
  };
  private readonly airPoints: THREE.Points;
  private readonly airUniforms: {
    uTime: THREE.IUniform<number>;
    uEye: THREE.IUniform<THREE.Vector3>;
    uMove: THREE.IUniform<THREE.Vector3>;
    uBox: THREE.IUniform<THREE.Vector3>;
    uSway: THREE.IUniform<number>;
    uSize: THREE.IUniform<number>;
    uAmount: THREE.IUniform<number>;
    uColor: THREE.IUniform<THREE.Color>;
    uOpacity: THREE.IUniform<number>;
  };

  private readonly mistMeshes: THREE.Mesh[] = [];
  private readonly stratiformClouds: THREE.Mesh[] = [];
  private readonly mistCenter = new THREE.Vector3();
  private readonly flocks: FlockGroup[] = [];
  private readonly faunaActors: FaunaActor[] = [];
  private readonly livingProps: Array<{
    readonly group: THREE.Group;
    readonly kind: 'float' | 'sway';
    readonly baseY: number;
    readonly baseRotY: number;
    readonly phase: number;
  }> = [];
  private readonly windmillRotors: Array<{
    readonly pivot: THREE.Group;
    readonly phase: number;
  }> = [];
  private readonly lighthouseBeams: Array<{
    readonly pivot: THREE.Group;
    readonly mat: THREE.MeshBasicMaterial;
    readonly phase: number;
  }> = [];
  private readonly balloonBatches: Array<{
    readonly batch: THREE.InstancedMesh;
    readonly localMatrix: THREE.Matrix4;
    readonly records: PropInstancesData['props'][string];
  }> = [];
  private readonly channelVessels: Array<{
    readonly group: THREE.Group;
    readonly centerX: number;
    readonly centerZ: number;
    readonly radiusX: number;
    readonly radiusZ: number;
    readonly angularSpeed: number;
    readonly phase: number;
  }> = [];
  private readonly companions: Companion[] = [];

  private readonly fishBatches = new Map<string, THREE.InstancedMesh>();
  private readonly fishItems: FishItem[] = [];
  private readonly powerupItems: PowerupItem[] = [];
  private readonly ringItems: RingItem[] = [];
  private ringGeo: THREE.BufferGeometry | null = null;
  private readonly tokenItems: TokenItem[] = [];
  private readonly padItems: PadItem[] = [];
  private readonly springItems: SpringItem[] = [];
  private readonly obstacleItems: ObstacleItem[] = [];
  private lastSimTime = 0;
  private nextRespawnCheckTime = 0;
  private readonly terrainMeshes: THREE.Mesh[] = [];
  private readonly bvhGeometries: THREE.BufferGeometry[] = [];
  private readonly groundRaycaster = new THREE.Raycaster();
  private readonly downDir = new THREE.Vector3(0, -1, 0);
  private readonly normalMatrix = new THREE.Matrix3();
  private readonly worldNormal = new THREE.Vector3();
  private livingSceneryBuilt = false;

  private readonly dummy = new THREE.Object3D();
  private readonly turnMatrix = new THREE.Matrix4();
  private readonly spinMatrix = new THREE.Matrix4();
  private readonly raycaster = new THREE.Raycaster();
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();
  private readonly waterBaseColor = new THREE.Color(0xffffff);
  private readonly waterSkyColor = new THREE.Color();
  private readonly waterTimeUniform = { value: 0 };
  private readonly caveSkyColor = new THREE.Color(0x3a4d84);
  private readonly caveGroundColor = new THREE.Color(0x18233c);
  private readonly caveLanternColor = new THREE.Color(0xffd084);
  private readonly caveCrystalColor = new THREE.Color(0xb88eff);
  private readonly shadowRes: number;
  private tunnelBlend = 0;

  private activeClimate: BlendedClimate = blendClimate(
    CLIMATE_PROFILES.beach,
    CLIMATE_PROFILES.beach,
    0,
  );
  private shadowsEnabled = true;

  constructor(scene: THREE.Scene, graph: SplineGraph, options?: { readonly isMobile?: boolean }) {
    const isMobile = options?.isMobile ?? false;
    this.scene = scene;
    this.graph = graph;
    this.scene.add(this.group);

    this.mood = {
      sunDir: new THREE.Vector3(0, 0.4, -0.9).normalize(),
      sunColor: new THREE.Color(0xfff6d8),
      shadeColor: new THREE.Color(1, 1, 1),
      lightColor: new THREE.Color(1, 1, 1),
      rays: 0.5,
      vignette: 0.3,
      saturation: 1.08,
    };

    // 1. Lights, BVH Raycasters & Fog
    this.raycaster.firstHitOnly = true;
    this.groundRaycaster.firstHitOnly = true;

    this.fog = new THREE.Fog(0xfef1d4, 120, 560);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(0x9fd2f8, 0x7c745c, 0.82);
    this.group.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0c8, 2.8);
    this.sunLight.castShadow = true;
    this.shadowRes = isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(this.shadowRes, this.shadowRes);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    this.sunLight.shadow.camera.left = -SHADOW_REACH;
    this.sunLight.shadow.camera.right = SHADOW_REACH;
    this.sunLight.shadow.camera.top = SHADOW_REACH;
    this.sunLight.shadow.camera.bottom = -SHADOW_REACH;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.035;
    this.group.add(this.sunLight, this.sunLight.target);

    // Shared PointLight reused by cave lantern/crystal glow & companion wisp/firefly (AGENTS.md rule)
    this.lamp = new THREE.PointLight(0xffd084, 0, 28, 1.5);
    this.group.add(this.lamp);

    // Unified matte storybook PBR material matching Blender terrain & props (`roughness: 0.86`)
    this.litMat = this.track(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.0,
      }),
    );
    const birdBuilt = createSkyBirdMaterial();
    this.birdMat = this.track(birdBuilt.material);
    this.birdSkyFillUniform = birdBuilt.skyFillUniform;
    this.glowMat = this.track(new THREE.MeshBasicMaterial({ vertexColors: true }));

    // Grounded contact shadow disc beneath bicycle
    const shadowTex = this.track(
      createSoftDiscTexture('rgba(16,18,24,0.68)', 'rgba(16,18,24,0.22)'),
    );
    const shadowGeo = this.track(new THREE.PlaneGeometry(1.75, 2.55));
    shadowGeo.rotateX(-Math.PI / 2);
    this.contactShadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.contactShadow = new THREE.Mesh(shadowGeo, this.contactShadowMat);
    this.contactShadow.renderOrder = 1;
    this.group.add(this.contactShadow);

    // 2. Painterly Rayleigh + Mie sky dome shader with cirrus wisps, solar corona & aurora
    this.skyUniforms = {
      uTop: { value: new THREE.Color(0x4fa4e0) },
      uMid: { value: new THREE.Color(0xaadcf2) },
      uLow: { value: new THREE.Color(0xfef1d4) },
      uSun: { value: new THREE.Color(0xfff5d4) },
      uSunDir: { value: new THREE.Vector3(0, 0.4, -0.9).normalize() },
      uSunSize: { value: 0.035 },
      uAurora: { value: 0 },
      uStars: { value: 0 },
      uTime: { value: 0 },
    };
    const skyGeo = this.track(new THREE.SphereGeometry(1450, 48, 28));
    const skyMat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: this.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        precision: 'highp',
      }),
    );
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -2;
    this.group.add(this.skyMesh);

    // 3. Crisp twinkling spectral starfield dome
    const starRng = mulberry32(20261214);
    const starCount = isMobile ? 520 : 1050;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    const starPhase = new Float32Array(starCount);
    const starSize = new Float32Array(starCount);
    const starPalette = [0xf6f8ff, 0xd8ecff, 0xfff2d6, 0xe8dcff] as const;
    const starTint = new THREE.Color();
    for (let i = 0; i < starCount; i += 1) {
      const theta = starRng() * Math.PI * 2;
      const y = 0.06 + starRng() ** 0.72 * 0.92;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const dist = 1280;
      starPos[i * 3] = Math.cos(theta) * r * dist;
      starPos[i * 3 + 1] = y * dist;
      starPos[i * 3 + 2] = Math.sin(theta) * r * dist;
      const hex = starPalette[Math.floor(starRng() * starPalette.length)] ?? 0xf6f8ff;
      starTint.setHex(hex);
      starCol[i * 3] = starTint.r;
      starCol[i * 3 + 1] = starTint.g;
      starCol[i * 3 + 2] = starTint.b;
      starPhase[i] = starRng();
      starSize[i] = 2.6 + starRng() ** 2 * 4.4;
    }
    const starGeo = this.track(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
    this.starUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    };
    const starsMat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERTEX,
        fragmentShader: STAR_FRAGMENT,
        uniforms: this.starUniforms,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    this.stars = new THREE.Points(starGeo, starsMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1;
    this.group.add(this.stars);

    // 4. Drifting 3D air particles pool
    const airRng = mulberry32(918273);
    const airCount = isMobile ? Math.round(AIR_COUNT * 0.5) : AIR_COUNT;
    const airPos = new Float32Array(airCount * 3);
    const airSeed = new Float32Array(airCount);
    for (let i = 0; i < airCount; i += 1) {
      airPos[i * 3] = (airRng() - 0.5) * AIR_BOX[0];
      airPos[i * 3 + 1] = (airRng() - 0.5) * AIR_BOX[1];
      airPos[i * 3 + 2] = (airRng() - 0.5) * AIR_BOX[2];
      airSeed[i] = airRng();
    }
    const airGeo = this.track(new THREE.BufferGeometry());
    airGeo.setAttribute('position', new THREE.BufferAttribute(airPos, 3));
    airGeo.setAttribute('aSeed', new THREE.BufferAttribute(airSeed, 1));
    this.airUniforms = {
      uTime: { value: 0 },
      uEye: { value: new THREE.Vector3() },
      uMove: { value: new THREE.Vector3(1, -0.5, 0.3) },
      uBox: { value: new THREE.Vector3(AIR_BOX[0], AIR_BOX[1], AIR_BOX[2]) },
      uSway: { value: 1 },
      uSize: { value: 0.1 },
      uAmount: { value: 0.5 },
      uColor: { value: new THREE.Color(0xffffff) },
      uOpacity: { value: 0 },
    };
    const airMat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: AIR_VERTEX,
        fragmentShader: AIR_FRAGMENT,
        uniforms: this.airUniforms,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.airPoints = new THREE.Points(airGeo, airMat);
    this.airPoints.frustumCulled = false;
    this.group.add(this.airPoints);

    // 5. Build interactive collectibles immediately; living scenery waits for terrain raycast grounding
    this.buildCollectibles();
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.ownedDisposables.push(item);
    return item;
  }

  get climate(): BlendedClimate {
    return this.activeClimate;
  }

  get tunnelBlendLevel(): number {
    return this.tunnelBlend;
  }

  setShadows(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    this.sunLight.castShadow = enabled;
    for (const batch of this.instancedBatches) {
      batch.castShadow = enabled && !batch.userData.skipShadowCast;
    }
    for (const actor of this.faunaActors) {
      actor.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = enabled;
        }
      });
    }
  }

  /**
   * Load Blender-exported terrain GLB (`island_terrain.glb` or `island2_terrain.glb`),
   * optional distant Island 2 snow-peak horizon silhouette (`island2_silhouette.glb`),
   * `pelican_props.glb`, `pelican_items.glb`, and `pelican_fauna.glb` + scatter `instances.json`.
   */
  async loadAssets(
    instances: PropInstancesData | null,
    onProgress?: (part: number) => void,
    options?: {
      readonly terrainGlb?: PelicanAssetFilename;
      readonly includeSilhouette?: boolean;
      readonly preloadedTerrainScene?: THREE.Group | null;
    },
  ): Promise<void> {
    const terrainGlb = options?.terrainGlb ?? 'island_terrain.glb';
    const includeSilhouette = options?.includeSilhouette ?? terrainGlb === 'island_terrain.glb';
    const bundle = createPelicanGltfLoader();
    try {
      let terrainLoaded = false;
      if (options?.preloadedTerrainScene) {
        this.installTerrain(options.preloadedTerrainScene);
        terrainLoaded = true;
      } else {
        try {
          const terrainGltf = await bundle.loader.loadAsync(pelicanAssetUrl(terrainGlb));
          this.installTerrain(terrainGltf.scene);
          terrainLoaded = true;
        } catch {
          // Fallback road/ocean ribbon ensures playable experience even before GLB export finishes
        }
      }
      onProgress?.(0.58);

      if (!terrainLoaded) {
        this.buildFallbackTerrain();
      }

      if (includeSilhouette) {
        try {
          const silGltf = await bundle.loader.loadAsync(pelicanAssetUrl('island2_silhouette.glb'));
          this.installDistantSilhouette(silGltf.scene);
        } catch {
          // Optional distant horizon proxy
        }
      }

      // Ground all procedural landmarks & high-altitude clouds via downward raycast against Island_Terrain
      this.buildLivingScenery();

      if (instances) {
        try {
          const propsGltf = await bundle.loader.loadAsync(pelicanAssetUrl('pelican_props.glb'));
          this.installPropInstances(propsGltf.scene, instances);
        } catch {
          // Props GLB optional fallback: island still renders cleanly
        }
      }
      onProgress?.(0.8);

      try {
        const itemsGltf = await bundle.loader.loadAsync(pelicanAssetUrl('pelican_items.glb'));
        this.installSculptedItems(itemsGltf.scene);
      } catch {
        // Procedural collectibles fallback if pelican_items.glb is unavailable
      }
      try {
        const faunaGltf = await bundle.loader.loadAsync(pelicanAssetUrl('pelican_fauna.glb'));
        this.installFauna(faunaGltf.scene);
      } catch {
        // Wildlife GLB optional: island still renders cleanly if unavailable
      }
      onProgress?.(1);
    } finally {
      bundle.dispose();
    }
  }

  private installTerrain(root: THREE.Group): void {
    this.terrainRoots.push(root);
    this.group.add(root);

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const nameLower = obj.name.toLowerCase();
      const parentName = obj.parent ? obj.parent.name.toLowerCase() : '';
      const combined = `${parentName} ${nameLower}`;

      // Detect 16 zone-split roads (`Road_beach`, `Road_sakura`, `Road_cave`, ...) and apply `pave.ts` textures!
      const roadMatch = /road_([a-z]+)/.exec(nameLower) ?? /road_([a-z]+)/.exec(parentName);
      if (roadMatch?.[1] && isZoneSlug(roadMatch[1])) {
        const zoneSlug = roadMatch[1];
        const profile = CLIMATE_PROFILES[zoneSlug];
        const zones = this.graph.getZones();
        const isClosedLoop = this.graph.isMainClosed();
        const zIdx = zones.findIndex((z) => z.slug === zoneSlug);
        const currZone = zones[zIdx];
        const prevZone =
          zIdx >= 0
            ? zIdx > 0
              ? zones[zIdx - 1]
              : isClosedLoop
                ? zones[zones.length - 1]
                : undefined
            : undefined;
        const nextZone =
          zIdx >= 0
            ? zIdx < zones.length - 1
              ? zones[zIdx + 1]
              : isClosedLoop
                ? zones[0]
                : undefined
            : undefined;
        const prevProfile = prevZone ? CLIMATE_PROFILES[prevZone.slug] : profile;
        const nextProfile = nextZone ? CLIMATE_PROFILES[nextZone.slug] : profile;
        const boundary: RoadBoundaryBlend | undefined = currZone
          ? {
              prevPave: prevProfile.pave,
              prevHex: prevProfile.road,
              nextPave: nextProfile.pave,
              nextHex: nextProfile.road,
              startV: currZone.startS / 8.0,
              endV: currZone.endS / 8.0,
              fadeV: 2.25,
            }
          : undefined;
        const prevMat = obj.material;
        const roadMat = this.track(createPaveRoadMaterial(profile.pave, profile.road, boundary));
        if (zoneSlug === 'neon') {
          // Wet rain-slick cyberpunk asphalt catching vibrant multi-color neon reflections
          roadMat.roughness = 0.24;
          roadMat.metalness = 0.22;
        } else if (zoneSlug === 'cave') {
          // Warm rustic wooden plank + inlaid stepping stones bridge catching golden lantern light
          roadMat.roughness = 0.72;
          roadMat.metalness = 0.05;
        }
        obj.material = roadMat;
        if (Array.isArray(prevMat)) {
          for (const m of prevMat) m.dispose();
        } else {
          prevMat.dispose();
        }
        obj.castShadow = false;
        obj.receiveShadow = true;
        return;
      }

      if (combined.includes('island_water') || nameLower.includes('water')) {
        obj.castShadow = false;
        obj.receiveShadow = true;
        this.enhanceWaterMaterial(obj);
      } else if (combined.includes('island_road') || nameLower.includes('road')) {
        obj.castShadow = false;
        obj.receiveShadow = true;
        this.harmonizeMatteMaterial(obj, 0.88);
      } else if (combined.includes('island_bridge') || nameLower.includes('bridge')) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        this.harmonizeMatteMaterial(obj, 0.86);
        this.enhanceBridgeMaterial(obj);
      } else if (combined.includes('island_cave') || nameLower.includes('cave')) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        this.attachBvh(obj);
        this.collisionMeshes.push(obj);
        this.enhanceCaveMaterial(obj);
      } else {
        obj.castShadow = true;
        obj.receiveShadow = true;
        this.harmonizeMatteMaterial(obj, 0.86);
        if (combined.includes('island_terrain') || nameLower.includes('terrain')) {
          this.enhanceTerrainMaterial(obj);
          this.attachBvh(obj);
          this.collisionMeshes.push(obj);
          this.terrainMeshes.push(obj);
        }
      }
    });
  }

  private installDistantSilhouette(silRoot: THREE.Group): void {
    this.terrainRoots.push(silRoot);
    silRoot.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.castShadow = false;
      node.receiveShadow = false;
      this.harmonizeMatteMaterial(node, 0.92);
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          // Distant 400m-950m snow peak keeps crisp atmospheric readability without heavy fog washout
          m.fog = false;
        }
      }
    });
    this.group.add(silRoot);
  }

  /**
   * Build an O(log N) three-mesh-bvh acceleration structure on heavy collision/terrain geometry
   * so camera anti-clipping and ground probes stay <0.05ms/frame at locked 60fps.
   */
  private attachBvh(mesh: THREE.Mesh): void {
    const geo = mesh.geometry;
    if (!geo.boundsTree) {
      computeBoundsTree.call(geo);
      this.bvhGeometries.push(geo);
    }
    mesh.raycast = acceleratedRaycast;
  }

  /** Never force `vertexColors: true` on a mesh whose geometry lacks a `color` attribute. */
  private syncVertexColors(mesh: THREE.Mesh, mat: THREE.Material): boolean {
    const hasVCol = Boolean(mesh.geometry.getAttribute('color'));
    if ('vertexColors' in mat) {
      (mat as THREE.MeshStandardMaterial).vertexColors = hasVCol;
    }
    return hasVCol;
  }

  private harmonizeMatteMaterial(mesh: THREE.Mesh, minRoughness: number): void {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      this.syncVertexColors(mesh, mat);
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.roughness = Math.max(mat.roughness, minRoughness);
        mat.metalness = Math.min(mat.metalness, 0.06);
      }
    }
  }

  /**
   * Enrich `Island_Terrain` with lightweight world-space procedural geological strata,
   * rock crag striations, painterly micro-texture, and cool hemisphere sky-wrap lift for airy shadows.
   */
  private enhanceTerrainMaterial(mesh: THREE.Mesh): void {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const skyFillU = this.birdSkyFillUniform;
    const auroraU = this.skyUniforms.uAurora;
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      mat.roughness = 0.88;
      mat.metalness = 0.02;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTerrainSkyFill = skyFillU;
        shader.uniforms.uTerrainAurora = auroraU;
        shader.vertexShader =
          'varying vec3 vTerrainWPos;\nvarying vec3 vTerrainWNorm;\n' +
          shader.vertexShader.replace(
            '#include <worldpos_vertex>',
            `#include <worldpos_vertex>
  vTerrainWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vTerrainWNorm = normalize(mat3(modelMatrix) * objectNormal);`,
          );
        shader.fragmentShader =
          `uniform vec3 uTerrainSkyFill;
uniform float uTerrainAurora;
varying vec3 vTerrainWPos;
varying vec3 vTerrainWNorm;
float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
    mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
` +
          shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
  vec3 tN = normalize(vTerrainWNorm);
  float tSlope = clamp(1.0 - abs(tN.y), 0.0, 1.0);
  // Multi-scale painterly ground mottling (grass blades, sand ripples, snow wind drifts)
  float gCoarse = tNoise(vTerrainWPos.xz * 0.055);
  float gFine = tNoise(vTerrainWPos.xz * 0.24 + vec2(gCoarse * 1.4));
  float gMicro = tNoise(vTerrainWPos.xz * 0.85);
  float groundDetail = (gCoarse - 0.5) * 0.14 + (gFine - 0.5) * 0.11 + (gMicro - 0.5) * 0.06;
  // Geological rock strata & cliff fracture bands on sloped mountain walls
  float strataWarp = (gCoarse - 0.5) * 5.2 + (gFine - 0.5) * 1.8;
  float strataBand = sin((vTerrainWPos.y + strataWarp) * 0.42);
  float strataCrisp = smoothstep(-0.35, 0.55, strataBand);
  float cragNoise = tNoise(vec2(vTerrainWPos.x + vTerrainWPos.z, vTerrainWPos.y * 1.6) * 0.11);
  float cliffMask = smoothstep(0.14, 0.48, tSlope);
  vec3 rockShade = mix(vec3(0.80, 0.78, 0.76), vec3(1.12, 1.09, 1.05), strataCrisp * 0.65 + cragNoise * 0.35);
  float microTint = 1.0 + groundDetail * (1.0 - cliffMask * 0.45);
  // Subtle natural sunlit-warm vs shade-cool biome cohesion (reduces flat "plastic toy" look on rolling hills)
  float macroWarm = tNoise(vTerrainWPos.xz * 0.018 + vec2(4.2, -3.1));
  vec3 hillCohesion = mix(vec3(0.94, 0.96, 0.92), vec3(1.04, 1.01, 0.94), macroWarm);
  diffuseColor.rgb *= mix(vec3(microTint) * hillCohesion, rockShade * (0.95 + gFine * 0.13), cliffMask * 0.78);
  // Wet shore & damp pebble darkening near sea/river waterline
  float wetShore = (1.0 - smoothstep(-0.3, 1.65, vTerrainWPos.y)) * (1.0 - cliffMask * 0.5);
  diffuseColor.rgb *= (1.0 - wetShore * 0.16);
  // Subtle crevice darkening on steep vertical fissures
  float fissure = smoothstep(0.68, 0.92, cragNoise) * cliffMask;
  diffuseColor.rgb *= (1.0 - fissure * 0.12);`,
            )
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
  // Airy Ghibli sky-bounce fill lifts backlit slopes without washing out sun/shadow contrast
  float skyFacing = 0.42 + 0.58 * clamp(tN.y * 0.5 + 0.5, 0.0, 1.0);
  totalEmissiveRadiance += diffuseColor.rgb * uTerrainSkyFill * (0.20 * skyFacing);
  // Subtle cold emerald-violet polar aurora sheen on high-altitude snow slopes (>72m)
  float snowAlt = smoothstep(72.0, 138.0, vTerrainWPos.y) * uTerrainAurora;
  totalEmissiveRadiance += vec3(0.11, 0.30, 0.28) * (snowAlt * skyFacing * 0.32);`,
            );
      };
      mat.customProgramCacheKey = () => 'pelican-terrain-strata-v3';
      mat.needsUpdate = true;
    }
  }

  /**
   * P0 Mobile-Safe Procedural Stone-Bridge Polish (0 extra draw calls):
   * - Tactile matte sandstone/limestone micro-grain & roughness modulation
   * - Damp waterline darkening + organic emerald-olive moss creeping under stone arches & abutment piers
   * - Airy Ghibli sky-bounce fill keeping stone undersides dimensional rather than flat dark
   */
  private enhanceBridgeMaterial(mesh: THREE.Mesh): void {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const skyFillU = this.birdSkyFillUniform;
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      mat.roughness = 0.88;
      mat.metalness = 0.02;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uBridgeSkyFill = skyFillU;
        shader.vertexShader =
          'varying vec3 vBridgeWPos;\nvarying vec3 vBridgeWNorm;\n' +
          shader.vertexShader.replace(
            '#include <worldpos_vertex>',
            `#include <worldpos_vertex>
  vBridgeWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vBridgeWNorm = normalize(mat3(modelMatrix) * objectNormal);`,
          );
        shader.fragmentShader =
          `uniform vec3 uBridgeSkyFill;
varying vec3 vBridgeWPos;
varying vec3 vBridgeWNorm;
float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(bHash(i), bHash(i + vec2(1.0, 0.0)), u.x),
    mix(bHash(i + vec2(0.0, 1.0)), bHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
` +
          shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
  vec3 bN = normalize(vBridgeWNorm);
  // Triplanar-lite world coordinates for crisp matte stone micro-grain & weathered mortar
  vec2 bUv = vBridgeWPos.xz * 0.55 + vec2(vBridgeWPos.y * 0.42, -vBridgeWPos.y * 0.31);
  float bCoarse = bNoise(bUv * 0.55);
  float bGrain = bNoise(bUv * 3.2 + vec2(bCoarse * 1.6));
  float bMicro = bNoise(bUv * 9.5);
  float matteMod = 0.91 + 0.10 * bCoarse + 0.06 * bGrain + 0.03 * bMicro;
  diffuseColor.rgb *= matteMod;

  // Mask out dark neon steel & saturated desert terracotta so moss grows strictly on stone/timber arches!
  float cMax = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float cMin = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float stoneNeutral = smoothstep(0.16, 0.44, cMax) * (1.0 - smoothstep(0.18, 0.36, cMax - cMin));
  float waterBand = 1.0 - smoothstep(1.2, 13.5, vBridgeWPos.y);
  float archSoffit = smoothstep(0.05, -0.62, bN.y);
  float topLedge = smoothstep(0.45, 0.92, bN.y);
  float mossNoise = bNoise(vBridgeWPos.xz * 0.28 + vec2(vBridgeWPos.y * 0.38)) * 0.65 + bGrain * 0.35;
  float mossZone = clamp(waterBand * 0.95 + archSoffit * 0.72 + topLedge * waterBand * 0.55, 0.0, 1.0);
  float mossMask = smoothstep(0.44, 0.78, mossNoise + mossZone * 0.34 - 0.16) * stoneNeutral * mossZone;
  vec3 mossTint = mix(vec3(0.20, 0.39, 0.19), vec3(0.36, 0.54, 0.24), bCoarse);
  diffuseColor.rgb = mix(diffuseColor.rgb, mossTint, mossMask * 0.62);

  // Wet damp darkening along lower pier bases near sea & river level (Y < 5.5m)
  float dampLine = (1.0 - smoothstep(0.4, 5.2, vBridgeWPos.y)) * stoneNeutral;
  diffuseColor.rgb *= (1.0 - dampLine * (0.20 + 0.08 * bGrain));`,
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
  // Frosted matte stone roughness variation (slightly smoother on wet waterline bases)
  float bRoughGrain = bNoise(vBridgeWPos.xz * 2.4 + vec2(vBridgeWPos.y * 1.9));
  float bDampRough = 1.0 - smoothstep(0.2, 4.5, vBridgeWPos.y);
  roughnessFactor = clamp(roughnessFactor + (bRoughGrain - 0.5) * 0.14 - bDampRough * 0.18, 0.52, 0.98);`,
            )
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
  float bSkyFac = 0.45 + 0.55 * clamp(bN.y * 0.5 + 0.5, 0.0, 1.0);
  totalEmissiveRadiance += diffuseColor.rgb * uBridgeSkyFill * (0.18 * bSkyFac);`,
            );
      };
      mat.customProgramCacheKey = () => 'pelican-bridge-moss-grain-v1';
      mat.needsUpdate = true;
    }
  }

  /**
   * Physically-grounded single-pass natural water (mobile-60fps safe, zero noise speckles, zero jelly glow!):
   * - Distance-filtered silky liquid normals (eliminating grazing-angle aliasing & zebra blotches!)
   * - True Schlick Fresnel sky/horizon & forested-bank reflection + soft solar sheen
   * - Directional backlit Subsurface Scattering (SSS) jade-turquoise translucency
   * - Restrained shallow refraction & zero-edge feathered shore transparency melting into wet pebble banks
   */
  private enhanceWaterMaterial(mesh: THREE.Mesh): void {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const timeU = this.waterTimeUniform;
    const sunDirU = this.skyUniforms.uSunDir;
    const sunColU = this.skyUniforms.uSun;
    const skyTopU = this.skyUniforms.uTop;
    const skyLowU = this.skyUniforms.uLow;
    const starsU = this.skyUniforms.uStars;
    for (const mat of mats) {
      this.syncVertexColors(mesh, mat);
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.color.setHex(0xffffff);
        mat.roughness = 0.08;
        mat.metalness = 0.08;
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0.0;
        mat.transparent = true;
        mat.opacity = 0.98;
        mat.side = THREE.DoubleSide;
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uWaterTime = timeU;
          shader.uniforms.uWaterSunDir = sunDirU;
          shader.uniforms.uWaterSunCol = sunColU;
          shader.uniforms.uWaterSkyTop = skyTopU;
          shader.uniforms.uWaterSkyLow = skyLowU;
          shader.uniforms.uWaterStars = starsU;
          shader.vertexShader =
            'varying vec3 vWaterWPos;\nvarying vec3 vWaterToCamW;\n' +
            shader.vertexShader.replace(
              '#include <worldpos_vertex>',
              `#include <worldpos_vertex>
  vec4 waterWorld = modelMatrix * vec4(transformed, 1.0);
  vWaterWPos = waterWorld.xyz;
  vWaterToCamW = cameraPosition - waterWorld.xyz;`,
            );
          shader.fragmentShader =
            `uniform float uWaterTime;
uniform vec3 uWaterSunDir;
uniform vec3 uWaterSunCol;
uniform vec3 uWaterSkyTop;
uniform vec3 uWaterSkyLow;
uniform float uWaterStars;
varying vec3 vWaterWPos;
varying vec3 vWaterToCamW;
` +
            shader.fragmentShader
              .replace(
                '#include <color_fragment>',
                `#include <color_fragment>
  // Distinguish elevated inland rivers/lakes (Y > 0.25m) from open ocean (Y == 0)
  float wInland = smoothstep(0.20, 0.85, vWaterWPos.y);
  // Recover normalized depth from Blender vertex-color alpha (ocean: 0.54..0.98, river/lake: 0.0..0.86)
  float wDepthNorm = mix(
    clamp((diffuseColor.a - 0.54) / 0.42, 0.0, 1.0),
    clamp(diffuseColor.a / 0.84, 0.0, 1.0),
    wInland
  );
  vec2 wp = vWaterWPos.xz;
  float camDist = length(vWaterToCamW);
  vec3 wView = vWaterToCamW / max(camDist, 0.001);
  // Analytic distance anti-aliasing filter: prevents grazing-angle ripple noise & shimmering blotches!
  float distAA = 1.0 / (1.0 + camDist * 0.022);
  float midAA = 1.0 / (1.0 + camDist * 0.042);

  // Calm coastal ocean swells
  float o1 = dot(wp, vec2(0.14, 0.09)) + uWaterTime * 1.10;
  float o2 = dot(wp, vec2(-0.11, 0.16)) - uWaterTime * 0.85;
  float o3 = dot(wp, vec2(0.26, -0.21)) + uWaterTime * 1.55;
  float oAmp = (0.42 + 0.58 * smoothstep(0.0, 0.35, wDepthNorm)) * distAA;
  float oDx = (0.036 * cos(o1) * 0.14 - 0.030 * cos(o2) * 0.11 + 0.014 * cos(o3) * 0.26 * midAA) * oAmp;
  float oDz = (0.036 * cos(o1) * 0.09 + 0.030 * cos(o2) * 0.16 - 0.014 * cos(o3) * 0.21 * midAA) * oAmp;
  float oWaveH = 0.5 * sin(o1) + 0.35 * sin(o2) + 0.15 * sin(o3);

  // Smooth downstream river & alpine lake surface flow (clean silky ripples — ZERO noisy high-freq zebra bands!)
  vec2 flowFwd = vec2(-0.56, 0.83);
  vec2 flowSide = vec2(0.83, 0.56);
  float fAlong = dot(wp, flowFwd);
  float fAcross = dot(wp, flowSide);
  float r1 = fAlong * 0.36 - uWaterTime * 1.55 + sin(fAcross * 0.28) * 0.65;
  float r2 = fAlong * 0.62 + fAcross * 0.44 - uWaterTime * 2.05;
  float r3 = fAlong * 0.74 - fAcross * 0.52 - uWaterTime * 2.35;
  float rAmp = (0.28 + 0.72 * smoothstep(0.05, 0.40, wDepthNorm)) * distAA;
  float rDx = (0.020 * cos(r1) * -0.20 + 0.013 * cos(r2) * 0.02 + 0.010 * cos(r3) * -0.84 * midAA) * rAmp;
  float rDz = (0.020 * cos(r1) * 0.30 + 0.013 * cos(r2) * 0.76 + 0.010 * cos(r3) * 0.32 * midAA) * rAmp;
  float rWaveH = 0.55 * sin(r1) + 0.25 * sin(r2) + 0.20 * sin(r3);

  float dhdx = mix(oDx, rDx, wInland);
  float dhdz = mix(oDz, rDz, wInland);
  float waveCrest = clamp(mix(oWaveH, rWaveH, wInland) * 0.5 + 0.5, 0.0, 1.0);
  // Subtle calm liquid normal tilt (smooth mirror-like valley water without noisy sparkling facets)
  vec3 wNorm = normalize(vec3(-dhdx * mix(4.2, 3.2, wInland), 1.0, -dhdz * mix(4.2, 3.2, wInland)));

  // 1. Physically-grounded Beer-Lambert depth absorption (clear mineral shallows -> deep emerald-slate center)
  vec3 shallowTint = mix(vec3(0.24, 0.50, 0.48), vec3(0.20, 0.46, 0.47), wInland);
  vec3 deepWaterCol = mix(vec3(0.06, 0.22, 0.36), vec3(0.05, 0.19, 0.23), wInland);
  float absorb = 1.0 - exp(-wDepthNorm * mix(2.2, 2.6, wInland));
  vec3 bodyCol = mix(mix(diffuseColor.rgb, shallowTint, 0.35), deepWaterCol, absorb * mix(0.45, 0.68, wInland));

  // 2. Restrained, soft shallow refraction (subtle refracted sunlit bed warmth strictly near shore, zero noise grid!)
  float daySunVis = 1.0 - uWaterStars * 0.80;
  float shallowRefr = (1.0 - smoothstep(0.05, 0.58, wDepthNorm)) * (1.0 - smoothstep(14.0, 42.0, camDist));
  float softDapple = 0.5 + 0.5 * sin(wp.x * 0.52 + wNorm.x * 2.2 - uWaterTime * 0.9) * cos(wp.y * 0.48 + wNorm.z * 2.2 - uWaterTime * 0.75);
  bodyCol += uWaterSunCol * (softDapple * shallowRefr * 0.045 * daySunVis);

  // 3. Directional Subsurface Scattering (SSS): backlit jade-turquoise glow transmitted through wave swells & shallows
  vec3 wSunD = normalize(uWaterSunDir);
  vec3 sssHalf = normalize(wSunD + wNorm * 0.45);
  float sssForward = pow(clamp(dot(wView, -sssHalf), 0.0, 1.0), 3.0);
  float sssShallow = 1.0 - smoothstep(0.12, 0.82, wDepthNorm);
  vec3 sssTint = mix(vec3(0.05, 0.36, 0.40), vec3(0.16, 0.54, 0.50), sssShallow);
  bodyCol += sssTint * uWaterSunCol * (sssForward * (0.24 + 0.32 * waveCrest) + sssShallow * 0.07) * daySunVis;

  // 4. Silky Natural Sky & Valley-Canopy Reflection via Schlick Fresnel (F0 = 0.02)
  float wNdotV = clamp(dot(wNorm, wView), 0.0, 1.0);
  float wFresnel = 0.02 + 0.98 * pow(1.0 - wNdotV, 5.0);
  vec3 wRefl = reflect(-wView, wNorm);
  float reflElev = clamp(wRefl.y, 0.0, 1.0);
  vec3 wSkyRefl = mix(uWaterSkyLow, uWaterSkyTop, smoothstep(0.0, 0.55, reflElev));
  // Soft mountain/forest canopy shadow reflection near valley riverbanks & low reflection angles
  vec3 valleyBounce = mix(vec3(0.14, 0.25, 0.22), uWaterSkyLow * 0.82, smoothstep(0.0, 0.25, reflElev));
  float bankShadow = wInland * (1.0 - smoothstep(0.10, 0.78, wDepthNorm)) * 0.42;
  vec3 envRefl = mix(wSkyRefl, valleyBounce, bankShadow * (1.0 - smoothstep(0.12, 0.48, reflElev)));
  float reflStrength = clamp(wFresnel * mix(0.68, 0.86, wInland) + wInland * 0.06, 0.0, 0.88);
  diffuseColor.rgb = mix(bodyCol, envRefl, reflStrength);

  // 5. Gentle ocean coastal surf only (rivers stay crystal-calm without noisy white shore stripes!)
  float oceanShore = (1.0 - wInland) * (1.0 - smoothstep(0.02, 0.28, wDepthNorm));
  float surfPhase = sin(wDepthNorm * 24.0 - uWaterTime * 2.05 + sin(wp.x * 0.07 + wp.y * 0.06) * 1.4);
  float foamEdge = oceanShore * smoothstep(0.32, 0.88, surfPhase * 0.5 + 0.5 + oceanShore * 0.32);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 0.98), foamEdge * 0.58);

  // 6. Seamless feathered shore transparency: inland water melts to alpha 0.0 right onto the wet pebble bank!
  float riverEdgeFade = smoothstep(0.0, 0.34, wDepthNorm);
  float riverAlpha = mix(0.0, 0.84, smoothstep(0.0, 0.78, wDepthNorm));
  float oceanAlpha = clamp(diffuseColor.a, 0.50, 0.98);
  float baseAlpha = mix(oceanAlpha, riverAlpha, wInland);
  float edgeMask = mix(1.0, riverEdgeFade, wInland);
  diffuseColor.a = clamp(max(baseAlpha, reflStrength * 0.76 * edgeMask + foamEdge * 0.60), 0.0, 0.96) * edgeMask;`,
              )
              .replace(
                '#include <normal_fragment_maps>',
                `#include <normal_fragment_maps>
  normal = normalize(normal + vec3(dhdx * 2.2, 0.0, dhdz * 2.2));`,
              )
              .replace(
                '#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>
  // Smooth silky sunlight sheen across calm ripples (NO harsh aliased sparkling speckles!)
  float sunSheen = pow(max(dot(wRefl, wSunD), 0.0), 84.0) * (0.52 - uWaterStars * 0.32) * distAA;
  float sunGlowBroad = pow(max(dot(wRefl, wSunD), 0.0), 18.0) * (0.08 - uWaterStars * 0.05);
  totalEmissiveRadiance += uWaterSunCol * (sunSheen + sunGlowBroad) * smoothstep(0.04, 0.32, wDepthNorm) * edgeMask;`,
              );
        };
        mat.customProgramCacheKey = () => 'pelican-physical-water-v7';
        mat.needsUpdate = true;
        this.waterBaseColor.setHex(0xffffff);
        this.waterMaterials.push(mat);
      }
    }
  }

  /**
   * Airy backlight sky-bounce lift for props + organic root-ground contact blending
   * + GPU vertex wind sway (or gentle water ripple bob for lotus pads/flowers).
   */
  private enhancePropMaterial(
    mat: THREE.MeshStandardMaterial,
    hasVCol: boolean,
    windSwayAmp: number,
    isFloatingWaterProp = false,
  ): void {
    mat.vertexColors = hasVCol;
    const skyFillU = this.birdSkyFillUniform;
    const timeU = this.waterTimeUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPropSkyFill = skyFillU;
      shader.uniforms.uPropTime = timeU;
      shader.vertexShader =
        'varying float vPropLocalY;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vPropLocalY = position.y;${
    isFloatingWaterProp
      ? `
  #ifdef USE_INSTANCING
    vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  #else
    vec3 instOrigin = vec3(0.0);
  #endif
  transformed.y += sin(uPropTime * 1.9 + instOrigin.x * 0.31 + instOrigin.z * 0.27) * 0.028;`
      : windSwayAmp > 0.001
        ? `
  float swayMask = clamp(position.y * 0.85, 0.0, 1.4);
  #ifdef USE_INSTANCING
    vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  #else
    vec3 instOrigin = vec3(0.0);
  #endif
  float breeze = sin(uPropTime * 2.15 + instOrigin.x * 0.19 + instOrigin.z * 0.15);
  transformed.x += breeze * ${windSwayAmp.toFixed(3)} * swayMask;
  transformed.z += cos(uPropTime * 1.75 + instOrigin.z * 0.21) * ${(windSwayAmp * 0.65).toFixed(3)} * swayMask;`
        : ''
  }`,
        );
      if (isFloatingWaterProp || windSwayAmp > 0.001) {
        shader.vertexShader = `uniform float uPropTime;\n${shader.vertexShader}`;
      }
      shader.fragmentShader =
        `uniform vec3 uPropSkyFill;\nvarying float vPropLocalY;\n` +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>${
              isFloatingWaterProp
                ? ''
                : `
  // Subtle root-ground contact grounding melts tree trunks & boulders organically into soil
  float rootGround = 1.0 - smoothstep(-0.08, 0.48, vPropLocalY);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.84, 0.86, 0.80), rootGround * 0.55);`
            }`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * uPropSkyFill * 0.24;`,
          );
    };
    mat.customProgramCacheKey = () =>
      `pelican-prop-skywrap-v2-${hasVCol ? 'vc' : 'novc'}-${windSwayAmp.toFixed(3)}-${isFloatingWaterProp ? 'flt' : 'gnd'}`;
    mat.needsUpdate = true;
  }

  private enableVertexColorEmissive(mat: THREE.MeshStandardMaterial, hasVCol: boolean): void {
    mat.vertexColors = hasVCol;
    mat.emissive.setHex(0xffffff);
    if (!hasVCol) {
      mat.needsUpdate = true;
      return;
    }
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
          totalEmissiveRadiance *= vColor.rgb;
        #endif`,
      );
    };
    mat.customProgramCacheKey = () => 'pelican-vcol-emissive-v1';
    mat.needsUpdate = true;
  }

  private enableCrystalShader(mat: THREE.MeshStandardMaterial, hasVCol: boolean): void {
    // True translucent, faceted, jewel-like quartz shader:
    // dark rich crystalline interior + icy Fresnel rim refraction + twinkling facet specular!
    mat.vertexColors = hasVCol;
    mat.flatShading = true;
    mat.transparent = true;
    mat.opacity = 0.86;
    mat.depthWrite = true;
    mat.roughness = 0.08;
    mat.metalness = 0.16;
    mat.emissive.setHex(0xffffff);
    mat.emissiveIntensity = 1.0;
    const timeU = this.crystalTimeUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCrystalTime = timeU;
      shader.vertexShader =
        'varying vec3 vCrystalWorldPos;\n' +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
  vec4 cwPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    cwPos = instanceMatrix * cwPos;
  #endif
  vCrystalWorldPos = (modelMatrix * cwPos).xyz;`,
        );
      shader.fragmentShader =
        'uniform float uCrystalTime;\nvarying vec3 vCrystalWorldPos;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
  // Deepen core jewel body so facets & icy Fresnel edges read as translucent glass instead of flat opaque pastel
  diffuseColor.rgb *= 0.42;`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
  #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
    vec3 cNorm = normalize(normal);
    vec3 cView = normalize(vViewPosition);
    float cNdotV = clamp(abs(dot(cNorm, cView)), 0.0, 1.0);
    float cFresnel = pow(1.0 - cNdotV, 2.25);
    // Crisp angle-dependent internal facet glint + subtle prismatic iridescence
    vec3 cRefl = reflect(-cView, cNorm);
    float cSpec1 = pow(max(dot(cRefl, normalize(vec3(0.45, 0.82, 0.35))), 0.0), 36.0);
    float cSpec2 = pow(max(dot(cRefl, normalize(vec3(-0.55, 0.65, -0.52))), 0.0), 28.0);
    float cTwinkle = 0.65 + 0.35 * sin(dot(vCrystalWorldPos, vec3(0.7, 1.1, 0.6)) + dot(cNorm, vec3(9.0, 13.0, 7.0)) + uCrystalTime * 1.4);
    vec3 jewelCore = vColor.rgb * (0.28 + 0.32 * (1.0 - cNdotV));
    vec3 icyRim = mix(vColor.rgb, vec3(0.92, 0.98, 1.0), 0.62) * (cFresnel * 1.38);
    vec3 facetGlint = mix(vColor.rgb, vec3(1.0), 0.82) * ((cSpec1 * 1.45 + cSpec2 * 0.95) * cTwinkle);
    totalEmissiveRadiance = jewelCore + icyRim + facetGlint;
  #endif`,
          );
    };
    mat.customProgramCacheKey = () => 'pelican-crystal-jewel-v2';
    mat.needsUpdate = true;
  }

  private enableCaveRiverShader(mat: THREE.MeshStandardMaterial, hasVCol: boolean): void {
    // Luminous subterranean turquoise-cyan & amethyst-reflected crystal cavern river + cascading waterfalls
    mat.vertexColors = hasVCol;
    mat.transparent = true;
    mat.opacity = 0.94;
    mat.side = THREE.DoubleSide;
    mat.roughness = 0.14;
    mat.metalness = 0.18;
    mat.emissive.setHex(0xffffff);
    mat.emissiveIntensity = 1.0;
    const timeU = this.crystalTimeUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRiverTime = timeU;
      shader.vertexShader =
        'varying vec3 vRiverWorldPos;\n' +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
  vRiverWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader =
        'uniform float uRiverTime;\nvarying vec3 vRiverWorldPos;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
  #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
    float w1 = sin(vRiverWorldPos.x * 0.42 + vRiverWorldPos.z * 0.36 + uRiverTime * 2.1);
    float w2 = cos(vRiverWorldPos.x * 0.68 - vRiverWorldPos.z * 0.54 - uRiverTime * 1.65);
    float caustic = smoothstep(0.32, 0.96, 0.5 + 0.28 * w1 + 0.22 * w2);
    vec3 riverGlow = vColor.rgb * (0.48 + 0.38 * caustic);
    vec3 sparkle = mix(vColor.rgb, vec3(0.86, 0.98, 1.0), 0.72) * (pow(caustic, 3.0) * 0.55);
    totalEmissiveRadiance = riverGlow + sparkle;
  #endif`,
        );
    };
    mat.customProgramCacheKey = () => 'pelican-cave-river-v1';
    mat.needsUpdate = true;
  }

  private enhanceCaveMaterial(mesh: THREE.Mesh): void {
    const hasVCol = Boolean(mesh.geometry.getAttribute('color'));
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const matName = `${mesh.name} ${mat.name}`.toLowerCase();
      if (matName.includes('crystal') || matName.includes('amethyst') || matName.includes('vein')) {
        this.enableCrystalShader(mat, hasVCol);
        this.crystalMaterials.push(mat);
      } else if (matName.includes('river') || matName.includes('waterfall')) {
        this.enableCaveRiverShader(mat, hasVCol);
      } else if (matName.includes('lantern')) {
        this.enableVertexColorEmissive(mat, hasVCol);
        mat.emissiveIntensity = 1.85;
        mat.roughness = 0.24;
        mat.metalness = 0.04;
      } else if (matName.includes('wood')) {
        this.enableVertexColorEmissive(mat, hasVCol);
        mat.emissiveIntensity = 0.08;
        mat.roughness = 0.86;
        mat.metalness = 0.03;
      } else {
        this.enableVertexColorEmissive(mat, hasVCol);
        mat.flatShading = true;
        mat.emissiveIntensity = 0.14;
        mat.roughness = Math.max(mat.roughness, 0.88);
        mat.metalness = Math.min(mat.metalness, 0.05);
      }
    }
  }

  private buildFallbackTerrain(): void {
    const fallbackGroup = new THREE.Group();
    const oceanGeo = this.track(new THREE.CircleGeometry(1200, 48));
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x4ca9bc,
        roughness: 0.25,
        metalness: 0.1,
      }),
    );
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.y = -0.35;
    ocean.receiveShadow = true;
    this.waterMaterials.push(oceanMat);
    fallbackGroup.add(ocean);

    const buildRibbon = (branchId: string, closed: boolean): void => {
      const length =
        branchId === 'main'
          ? this.graph.mainLength
          : (this.graph.getBranch(branchId)?.totalLength ?? 0);
      if (length <= 0) return;
      const step = 4;
      const count = Math.max(2, Math.floor(length / step));
      const positions: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];
      const tmpColor = new THREE.Color();

      for (let i = 0; i <= count; i += 1) {
        const s = i === count ? (closed ? 0 : length) : i * step;
        const frame = this.graph.sample(branchId, s);
        const half = frame.width * 0.5;
        positions.push(
          frame.pos[0] - frame.right[0] * half,
          frame.pos[1] - frame.right[1] * half,
          frame.pos[2] - frame.right[2] * half,
          frame.pos[0] + frame.right[0] * half,
          frame.pos[1] + frame.right[1] * half,
          frame.pos[2] + frame.right[2] * half,
        );
        tmpColor.setHex(CLIMATE_PROFILES[frame.zone].road);
        colors.push(tmpColor.r, tmpColor.g, tmpColor.b, tmpColor.r, tmpColor.g, tmpColor.b);
        if (i < count) {
          const base = i * 2;
          indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }

      const geo = this.track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const ribbon = new THREE.Mesh(geo, this.litMat);
      ribbon.receiveShadow = true;
      fallbackGroup.add(ribbon);
    };

    buildRibbon('main', true);
    for (const branch of this.graph.getBranches()) {
      buildRibbon(branch.id, false);
    }

    this.terrainRoots.push(fallbackGroup);
    this.group.add(fallbackGroup);
  }

  private installPropInstances(propsScene: THREE.Group, data: PropInstancesData): void {
    propsScene.updateMatrixWorld(true);

    const templates = new Map<
      string,
      Array<{ readonly mesh: THREE.Mesh; readonly localMatrix: THREE.Matrix4 }>
    >();

    const registerTemplate = (key: string, node: THREE.Object3D): void => {
      const normalized = normalizeName(key);
      if (templates.has(normalized)) return;
      const invParent = new THREE.Matrix4().copy(node.matrixWorld).invert();
      const parts: Array<{ readonly mesh: THREE.Mesh; readonly localMatrix: THREE.Matrix4 }> = [];
      node.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const localMatrix = new THREE.Matrix4().multiplyMatrices(invParent, child.matrixWorld);
          parts.push({ mesh: child, localMatrix });
        }
      });
      if (parts.length > 0) {
        templates.set(normalized, parts);
      }
    };

    for (const child of propsScene.children) {
      registerTemplate(child.name, child);
    }
    propsScene.traverse((node) => {
      if (node !== propsScene && node.name.length > 0) {
        registerTemplate(node.name, node);
      }
    });

    const instanceMatrix = new THREE.Matrix4();
    const composedMatrix = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    for (const [propKey, records] of Object.entries(data.props)) {
      if (records.length === 0) continue;
      const parts = templates.get(normalizeName(propKey));
      if (!parts) continue;

      for (const part of parts) {
        const clonedGeo = this.track(part.mesh.geometry.clone());
        const sourceMat = part.mesh.material;
        const clonedMat = Array.isArray(sourceMat)
          ? sourceMat.map((m) => this.track(m.clone()))
          : this.track(sourceMat.clone());

        // Multi-color cyberpunk neon strips & crystal clusters use glTF vertex colors (`COLOR_0`),
        // so multiply `totalEmissiveRadiance` by `vColor.rgb` to preserve vibrant 6-color HDR hues!
        const keyLower = normalizeName(propKey);
        const isNeonProp = keyLower.includes('neon');
        const isCrystalProp = keyLower.includes('crystal');
        const isLotusProp = keyLower.includes('lotus');
        const isFloatingProp = isLotusProp || keyLower.includes('rowboat');
        const isReedProp = keyLower.includes('reed');
        const isWindGroundCover =
          !isLotusProp &&
          (keyLower.includes('grass') ||
            keyLower.includes('wildflower') ||
            keyLower.includes('flower') ||
            isReedProp ||
            keyLower.includes('fern'));
        const isWindBush = keyLower.includes('bush') || keyLower.includes('shrub');
        const windAmp = isWindGroundCover ? 0.14 : isWindBush ? 0.06 : 0;
        const hasVCol = Boolean(clonedGeo.getAttribute('color'));
        const mats = Array.isArray(clonedMat) ? clonedMat : [clonedMat];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.vertexColors = hasVCol;
            if (m.emissive.getHex() === 0) {
              if (isNeonProp) {
                m.color.multiplyScalar(0.68);
                m.roughness = 0.42;
                m.metalness = 0.34;
              } else {
                m.roughness = Math.max(m.roughness, 0.86);
                m.metalness = Math.min(m.metalness, 0.04);
                this.enhancePropMaterial(m, hasVCol, windAmp, isFloatingProp);
              }
            } else {
              if (isCrystalProp) {
                this.enableCrystalShader(m, hasVCol);
                this.crystalMaterials.push(m);
              } else {
                this.enableVertexColorEmissive(m, hasVCol);
                m.emissiveIntensity = isNeonProp ? 1.12 : 1.06;
              }
            }
          }
        }

        const batch = new THREE.InstancedMesh(clonedGeo, clonedMat, records.length);
        // Skip shadow casting on lightweight floating lily pads, reeds & tiny micro-groundcover for mobile 60fps
        const skipShadowCast =
          isLotusProp ||
          isReedProp ||
          keyLower.includes('grass') ||
          keyLower.includes('wildflower') ||
          keyLower.includes('leaf_pile') ||
          keyLower.includes('starfish') ||
          keyLower.includes('seashell');
        batch.userData.skipShadowCast = skipShadowCast;
        batch.castShadow = this.shadowsEnabled && !skipShadowCast;
        batch.receiveShadow = true;

        for (let i = 0; i < records.length; i += 1) {
          const rec = records[i];
          if (!rec) continue;
          pos.set(rec.pos[0], rec.pos[1], rec.pos[2]);
          quat.setFromAxisAngle(yAxis, rec.rotY);
          scale.setScalar(rec.scale);
          instanceMatrix.compose(pos, quat, scale);
          composedMatrix.multiplyMatrices(instanceMatrix, part.localMatrix);
          batch.setMatrixAt(i, composedMatrix);
        }

        batch.instanceMatrix.needsUpdate = true;
        batch.computeBoundingSphere();
        this.instancedBatches.push(batch);
        this.group.add(batch);
        if (keyLower === 'balloon') {
          this.balloonBatches.push({
            batch,
            localMatrix: part.localMatrix.clone(),
            records,
          });
        }
      }
    }

    // Dynamic Building Anchor 1: Rotating windmill rotors mounted on each windmill hub
    const windmillRecords = data.props.windmill ?? [];
    const rotorParts = templates.get('windmill_rotor');
    if (windmillRecords.length > 0 && rotorParts && rotorParts.length > 0) {
      const hubOffset = new THREE.Vector3();
      for (let i = 0; i < windmillRecords.length; i += 1) {
        const rec = windmillRecords[i];
        if (!rec) continue;
        const pivot = new THREE.Group();
        hubOffset.set(0, 10.6 * rec.scale, 2.65 * rec.scale).applyAxisAngle(yAxis, rec.rotY);
        pivot.position.set(
          rec.pos[0] + hubOffset.x,
          rec.pos[1] + hubOffset.y,
          rec.pos[2] + hubOffset.z,
        );
        pivot.rotation.order = 'YXZ';
        pivot.rotation.y = rec.rotY;
        pivot.scale.setScalar(rec.scale);
        for (const part of rotorParts) {
          const rGeo = this.track(part.mesh.geometry.clone());
          const hasVCol = Boolean(rGeo.getAttribute('color'));
          const rMat = this.track(
            part.mesh.material instanceof THREE.MeshStandardMaterial
              ? part.mesh.material.clone()
              : new THREE.MeshStandardMaterial({ roughness: 0.86 }),
          );
          rMat.vertexColors = hasVCol;
          this.enhancePropMaterial(rMat, hasVCol, 0);
          const rMesh = new THREE.Mesh(rGeo, rMat);
          rMesh.applyMatrix4(part.localMatrix);
          rMesh.castShadow = this.shadowsEnabled;
          rMesh.receiveShadow = true;
          pivot.add(rMesh);
        }
        this.group.add(pivot);
        this.windmillRotors.push({ pivot, phase: i * 1.37 });
      }
    }

    // Dynamic Building Anchor 2: Feathered volumetric rotating light cones on offshore & cliff lighthouses
    const lighthouseRecords = data.props.lighthouse ?? [];
    if (lighthouseRecords.length > 0) {
      const coneLen = 46;
      const coneGeo = this.track(new THREE.ConeGeometry(4.8, coneLen, 20, 1, true));
      // Tip at (0,0,0), flaring outward along +Z; bake smooth axial vertex-color falloff (1 -> 0)
      // so AdditiveBlending feathers the far rim to zero with no visible cone cutoff!
      coneGeo.translate(0, -coneLen * 0.5, 0);
      coneGeo.rotateX(-Math.PI * 0.5);
      const posAttr = coneGeo.getAttribute('position');
      const vCols = new Float32Array(posAttr.count * 3);
      for (let vi = 0; vi < posAttr.count; vi += 1) {
        const z = posAttr.getZ(vi);
        const fade = Math.max(0, 1 - z / coneLen) ** 2.2;
        vCols[vi * 3] = fade;
        vCols[vi * 3 + 1] = fade * 0.93;
        vCols[vi * 3 + 2] = fade * 0.72;
      }
      coneGeo.setAttribute('color', new THREE.BufferAttribute(vCols, 3));
      for (let i = 0; i < lighthouseRecords.length; i += 1) {
        const rec = lighthouseRecords[i];
        if (!rec) continue;
        const beamMat = this.track(
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            vertexColors: true,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        const pivot = new THREE.Group();
        pivot.position.set(rec.pos[0], rec.pos[1] + 21.0 * rec.scale, rec.pos[2]);
        const beamA = new THREE.Mesh(coneGeo, beamMat);
        beamA.rotation.x = 0.06;
        beamA.renderOrder = 3;
        const beamB = new THREE.Mesh(coneGeo, beamMat);
        beamB.rotation.y = Math.PI;
        beamB.rotation.x = 0.06;
        beamB.renderOrder = 3;
        pivot.add(beamA, beamB);
        this.group.add(pivot);
        this.lighthouseBeams.push({ pivot, mat: beamMat, phase: i * 1.9 });
      }
    }

    disposeObjectSubtree(propsScene);
  }

  /** Replace procedural collectible/power-up geometries with Blender-sculpted meshes from `pelican_items.glb`. */
  private installSculptedItems(itemsScene: THREE.Group): void {
    const byName = new Map<string, THREE.BufferGeometry>();
    itemsScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const selfKey = normalizeName(obj.name);
        const parentKey = obj.parent ? normalizeName(obj.parent.name) : '';
        const geo = this.track(obj.geometry.clone());
        geo.computeBoundingBox();
        if (!byName.has(selfKey)) byName.set(selfKey, geo);
        if (parentKey && !byName.has(parentKey)) byName.set(parentKey, geo);
      }
    });

    const sculptedMat = this.track(createSculptedItemMaterial());

    const calibratedScale = (
      geo: THREE.BufferGeometry,
      targetMaxDim: number,
      fallbackScale: number,
    ): number => {
      const box = geo.boundingBox;
      if (!box) return fallbackScale;
      const sx = box.max.x - box.min.x;
      const sy = box.max.y - box.min.y;
      const sz = box.max.z - box.min.z;
      const maxDim = Math.max(sx, sy, sz);
      if (maxDim < 0.05) return fallbackScale;
      return Math.max(0.45, Math.min(1.6, targetMaxDim / maxDim));
    };

    const fishGeo = byName.get('item_fish') ?? byName.get('fish');
    const goldGeo = byName.get('item_gold_fish') ?? byName.get('gold_fish') ?? fishGeo;
    for (const [batchKey, batch] of this.fishBatches) {
      const targetGeo = batchKey === 'gold' ? goldGeo : fishGeo;
      if (targetGeo) {
        const isGlowBatch =
          batchKey === 'gold' || (isZoneSlug(batchKey) && ZONE_FISH[batchKey].glow);
        batch.geometry = targetGeo;
        batch.material = isGlowBatch ? this.glowMat : sculptedMat;
      }
    }

    const kindMap: Readonly<
      Record<PowerupKind, { readonly aliases: readonly string[]; readonly targetDim: number }>
    > = {
      bolt: { aliases: ['item_bolt', 'bolt'], targetDim: 1.1 },
      chili: { aliases: ['item_chili', 'chili'], targetDim: 1.14 },
      rocket: { aliases: ['item_rocket', 'rocket'], targetDim: 1.26 },
      magnet: { aliases: ['item_magnet', 'magnet'], targetDim: 1.1 },
    };
    for (const item of this.powerupItems) {
      const spec = kindMap[item.kind];
      for (const alias of spec.aliases) {
        const geo = byName.get(alias);
        if (geo) {
          const nextScale = calibratedScale(geo, spec.targetDim, item.baseScale);
          item.baseScale = nextScale;
          item.mesh.geometry = geo;
          item.mesh.material = sculptedMat;
          item.mesh.scale.setScalar(nextScale);
          break;
        }
      }
    }

    const sculptedRing = byName.get('item_ring') ?? byName.get('ring');
    if (sculptedRing) {
      this.ringGeo = sculptedRing;
      for (const r of this.ringItems) {
        r.mesh.geometry = sculptedRing;
      }
    }

    disposeObjectSubtree(itemsScene);
  }

  /**
   * Spawn articulated Blender wildlife (`pelican_fauna.glb`) grounded cleanly onto `Island_Terrain`
   * across iconic habitats: deer (pine/autumn), flamingos (palm/beach), herons (creek), penguins (aurora/dawn).
   */
  private installFauna(faunaScene: THREE.Group): void {
    const templateNodes = new Map<string, THREE.Object3D>();
    for (const child of faunaScene.children) {
      templateNodes.set(normalizeName(child.name), child);
    }
    faunaScene.traverse((node) => {
      if (node !== faunaScene && node.name.length > 0) {
        const key = normalizeName(node.name);
        if (!templateNodes.has(key)) templateNodes.set(key, node);
      }
    });

    const faunaDefs: ReadonlyArray<{
      readonly kind: FaunaKind;
      readonly rootKey: string;
      readonly headKey?: string;
      readonly wingLKey?: string;
      readonly wingRKey?: string;
      readonly zones: ReadonlyArray<{
        readonly slug: ZoneSlug;
        readonly count: number;
        readonly side?: -1 | 1;
        readonly offset: number;
        readonly minY: number;
        readonly scaleRange: readonly [number, number];
      }>;
    }> = [
      {
        kind: 'deer',
        rootKey: 'fauna_deer',
        headKey: 'fauna_deer_head',
        zones: [
          { slug: 'pine', count: 5, offset: 15.5, minY: 0.6, scaleRange: [0.95, 1.16] },
          { slug: 'autumn', count: 5, offset: 15.8, minY: 0.6, scaleRange: [0.95, 1.16] },
        ],
      },
      {
        kind: 'flamingo',
        rootKey: 'fauna_flamingo',
        headKey: 'fauna_flamingo_head',
        zones: [
          {
            slug: 'beach',
            count: 6,
            side: -1,
            offset: 11.2,
            minY: -0.15,
            scaleRange: [0.92, 1.12],
          },
          { slug: 'palm', count: 6, side: -1, offset: 11.4, minY: -0.15, scaleRange: [0.92, 1.14] },
        ],
      },
      {
        kind: 'heron',
        rootKey: 'fauna_heron',
        headKey: 'fauna_heron_head',
        zones: [
          { slug: 'creek', count: 7, side: -1, offset: 10.6, minY: -0.2, scaleRange: [0.94, 1.15] },
        ],
      },
      {
        kind: 'penguin',
        rootKey: 'fauna_penguin',
        wingLKey: 'fauna_penguin_wing_l',
        wingRKey: 'fauna_penguin_wing_r',
        zones: [
          { slug: 'aurora', count: 7, offset: 9.8, minY: 0.25, scaleRange: [0.92, 1.16] },
          { slug: 'dawn', count: 5, offset: 10.2, minY: 0.25, scaleRange: [0.9, 1.12] },
        ],
      },
      {
        kind: 'camel',
        rootKey: 'fauna_camel',
        headKey: 'fauna_camel_head',
        zones: [{ slug: 'desert', count: 6, offset: 13.5, minY: 0.4, scaleRange: [0.94, 1.16] }],
      },
      {
        kind: 'sheep',
        rootKey: 'fauna_sheep',
        headKey: 'fauna_sheep_head',
        zones: [
          { slug: 'flower', count: 7, offset: 12.4, minY: 0.4, scaleRange: [0.9, 1.14] },
          { slug: 'balloon', count: 6, offset: 12.2, minY: 0.4, scaleRange: [0.9, 1.14] },
        ],
      },
    ];

    const rng = mulberry32(20261217);
    const hasTerrainRaycast = this.terrainMeshes.length > 0;
    const usedTemplates = new Set<THREE.Object3D>();

    for (const def of faunaDefs) {
      const template = templateNodes.get(def.rootKey);
      if (!template) continue;

      // Harmonize matte storybook finish once on the shared template before cloning
      template.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          this.track(node.geometry);
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of mats) {
            this.track(m);
            if (m instanceof THREE.MeshStandardMaterial) {
              m.roughness = Math.max(m.roughness, 0.84);
              m.metalness = Math.min(m.metalness, 0.04);
            }
          }
        }
      });
      usedTemplates.add(template);

      for (const habitat of def.zones) {
        const zone = this.graph.findZoneBySlug(habitat.slug);
        if (!zone) continue;
        const len = zone.endS - zone.startS;
        for (let i = 0; i < habitat.count; i += 1) {
          const frac = (i + 0.5) / habitat.count;
          const s = zone.startS + len * (0.08 + frac * 0.84);
          const frame = this.graph.sample('main', s);
          if (
            frame.surface === 'launch' ||
            frame.surface === 'bridge' ||
            frame.surface === 'tunnel'
          ) {
            continue;
          }

          const side: -1 | 1 = habitat.side ?? (i % 2 === 0 ? -1 : 1);
          const minSafeOffset =
            def.kind === 'deer' ? frame.width * 0.5 + 11.0 : frame.width * 0.5 + 5.5;
          const lateral = side * Math.max(minSafeOffset, habitat.offset + (rng() - 0.5) * 3.0);
          const px = frame.pos[0] + frame.right[0] * lateral;
          const pz = frame.pos[2] + frame.right[2] * lateral;
          if (this.graph.isPointNearAnyRoad(px, frame.pos[1], pz, 5.0, s)) continue;

          let py = frame.pos[1];
          if (hasTerrainRaycast) {
            const hit = this.raycastTerrainDown(px, pz);
            if (!hit || hit.normalY < 0.84 || hit.y < habitat.minY) continue;
            // Blender fauna models already carry a -0.12m anchor pad at y=0
            py = hit.y - 0.03;
          }

          const clone = template.clone(true);
          clone.position.set(px, py, pz);
          // Angle naturally toward/obliquely across the road so riders catch crisp side/3-4 silhouettes
          const towardRoad = frame.yaw + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
          const rotY = towardRoad + (rng() - 0.5) * 1.15;
          clone.rotation.set(0, rotY, 0);
          const sScale =
            habitat.scaleRange[0] + rng() * (habitat.scaleRange[1] - habitat.scaleRange[0]);
          clone.scale.setScalar(sScale);

          let head: THREE.Object3D | null = null;
          let wingL: THREE.Object3D | null = null;
          let wingR: THREE.Object3D | null = null;

          clone.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.castShadow = this.shadowsEnabled;
              child.receiveShadow = true;
            }
            const key = normalizeName(child.name);
            if (def.headKey && key === def.headKey) head = child;
            if (def.wingLKey && key === def.wingLKey) wingL = child;
            if (def.wingRKey && key === def.wingRKey) wingR = child;
          });

          this.group.add(clone);
          this.faunaActors.push({
            kind: def.kind,
            root: clone,
            head,
            wingL,
            wingR,
            baseY: py,
            baseRotY: rotY,
            phase: rng() * Math.PI * 2,
            rate: 0.78 + rng() * 0.44,
          });
        }
      }
    }

    // Dispose any unused meshes from faunaScene without touching shared tracked templates
    faunaScene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      let ancestor: THREE.Object3D | null = node;
      while (ancestor) {
        if (usedTemplates.has(ancestor)) return;
        ancestor = ancestor.parent;
      }
      node.geometry.dispose();
      const mat = node.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat.dispose();
      }
    });
  }

  private buildCollectibles(): void {
    const rng = mulberry32(20261215);

    // Align road-mounted geometry cleanly onto the 3D road basis (X=right, Y=up, Z=-tan)
    const basisMat = new THREE.Matrix4();
    const vx = new THREE.Vector3();
    const vy = new THREE.Vector3();
    const vz = new THREE.Vector3();
    const alignToRoadFrame = (obj: THREE.Object3D, frame: SplineFrame): void => {
      vx.set(frame.right[0], frame.right[1], frame.right[2]);
      vy.set(frame.up[0], frame.up[1], frame.up[2]);
      vz.set(-frame.tan[0], -frame.tan[1], -frame.tan[2]);
      basisMat.makeBasis(vx, vy, vz);
      obj.quaternion.setFromRotationMatrix(basisMat);
    };

    // Place playful tumble barricades FIRST so collectibles/pads/rings keep strict clearance
    const obstacleShape = buildObstacle(2.8);
    this.track(obstacleShape.lit);
    this.track(obstacleShape.glow);
    const placedObstacles: Array<{ readonly branchId: string; readonly s: number }> = [];

    const hasObstacleNear = (branchId: string, s: number, minGap = 14): boolean => {
      for (const ob of placedObstacles) {
        if (ob.branchId !== branchId) continue;
        const delta =
          branchId === 'main' ? Math.abs(this.graph.signedDeltaMain(s, ob.s)) : Math.abs(s - ob.s);
        if (delta < minGap) return true;
      }
      return false;
    };

    // Strict >= 25m forkS / mergeS clearance check for all runtime road barricades & obstacles
    const isNearJunction = (
      branchId: string,
      s: number,
      px: number,
      pz: number,
      minGap = 26.5,
    ): boolean => {
      for (const br of this.graph.getBranches()) {
        const forkFrame = this.graph.sample(br.parent, br.forkS);
        const mergeFrame = this.graph.sample(br.parent, br.mergeS);
        if (
          Math.hypot(px - forkFrame.pos[0], pz - forkFrame.pos[2]) < minGap ||
          Math.hypot(px - mergeFrame.pos[0], pz - mergeFrame.pos[2]) < minGap
        ) {
          return true;
        }
        if (branchId === br.parent) {
          const df =
            branchId === 'main'
              ? Math.abs(this.graph.signedDeltaMain(s, br.forkS))
              : Math.abs(s - br.forkS);
          const dm =
            branchId === 'main'
              ? Math.abs(this.graph.signedDeltaMain(s, br.mergeS))
              : Math.abs(s - br.mergeS);
          if (df < minGap || dm < minGap) return true;
        } else if (branchId === br.id) {
          if (s < minGap || br.totalLength - s < minGap) return true;
        }
      }
      return false;
    };

    const beachZone = this.graph.findZoneBySlug('beach');
    const openingSpawnS = beachZone?.spawnS ?? -1;
    // Keep opening hero camera & immediate start zone cleanly free of cluttered collectibles
    const isInOpeningSafeZone = (branchId: string, s: number): boolean => {
      if (openingSpawnS < 0 || branchId !== 'main') return false;
      const delta = this.graph.signedDeltaMain(openingSpawnS, s);
      return delta >= -26 && delta <= 34;
    };

    const placeObstacle = (branchId: string, s: number, laneSide: -1 | 1): void => {
      if (isInOpeningSafeZone(branchId, s)) return;
      const frame = this.graph.sample(branchId, s);
      if (frame.surface === 'launch' || frame.width < 8.0) return;
      const laneOffset = laneSide * Math.min(2.6, frame.width * 0.27);
      const pos = new THREE.Vector3(
        frame.pos[0] + frame.right[0] * laneOffset,
        frame.pos[1] + 0.03,
        frame.pos[2] + frame.right[2] * laneOffset,
      );
      if (isNearJunction(branchId, s, pos.x, pos.z, 26.5)) return;
      const obGroup = new THREE.Group();
      obGroup.position.copy(pos);
      alignToRoadFrame(obGroup, frame);
      const bodyMesh = new THREE.Mesh(obstacleShape.lit, this.litMat);
      bodyMesh.castShadow = true;
      const lampMesh = new THREE.Mesh(obstacleShape.glow, this.glowMat);
      obGroup.add(bodyMesh, lampMesh);
      this.group.add(obGroup);

      placedObstacles.push({ branchId, s });
      this.obstacleItems.push({
        homePos: pos.clone(),
        homeQuat: obGroup.quaternion.clone(),
        homeYaw: frame.yaw,
        group: obGroup,
        vel: new THREE.Vector3(),
        groundY: frame.pos[1],
        hit: false,
        hitAt: -1,
        settled: false,
        topplePitch: 0,
        topplePitchVel: 0,
        yawSpin: 0,
        yawSpinVel: 0,
      });
    };

    for (const zone of this.graph.getZones()) {
      const len = zone.endS - zone.startS;
      if (zone.slug !== 'cloudbridge' && zone.slug !== 'cave') {
        placeObstacle('main', zone.startS + len * 0.6, zone.index % 2 === 0 ? 1 : -1);
      }
    }

    // 1. Fish arcs across all 16 zones + 3 Y-branches (strictly clear of obstacles)
    interface PendingFish {
      readonly pos: THREE.Vector3;
      readonly phase: number;
      readonly gold: boolean;
      readonly batchKey: string;
      readonly spec: FishSpec;
    }

    const pendingFish: PendingFish[] = [];
    const goldSpec: FishSpec = { form: 'round', body: 0xffd24a, fin: 0xfff5b8, glow: true };

    // Open broken-bridge chasm intervals so ground items never float over empty chasms
    const chasmSpans: Array<{
      readonly branchId: string;
      readonly s0: number;
      readonly s1: number;
    }> = [];
    for (const feat of this.graph.getGlideFeatures()) {
      if (feat.kind !== 'ramp') continue;
      if (feat.id === 'cloudbridge_arch_ramp') {
        chasmSpans.push({ branchId: feat.branchId, s0: feat.s - 2, s1: feat.s + 22 });
      } else if (feat.id === 'cloudbridge_creek_ramp') {
        chasmSpans.push({ branchId: feat.branchId, s0: feat.s - 2, s1: feat.s + 24 });
      } else if (feat.id === 'dawn_snow_ramp') {
        chasmSpans.push({ branchId: feat.branchId, s0: feat.s - 2, s1: feat.s + 20 });
      }
    }
    const inOpenChasm = (branchId: string, s: number): boolean => {
      for (const ch of chasmSpans) {
        if (ch.branchId === branchId && s >= ch.s0 && s <= ch.s1) return true;
      }
      return false;
    };

    const scatterFishAlong = (branchId: string, length: number, stepMeters: number): void => {
      for (let baseS = 24; baseS < length - 24; baseS += stepMeters) {
        const probe = this.graph.sample(branchId, baseS);
        if (probe.surface === 'launch' || inOpenChasm(branchId, baseS)) continue;

        const maxLane = Math.max(1.4, probe.width * 0.32);
        const lane = (Math.floor(rng() * 3) - 1) * maxLane;
        const arcCount = 4 + Math.floor(rng() * 3);
        const spec = ZONE_FISH[probe.zone];
        const isGoldArc = rng() < 0.14;

        for (let k = 0; k < arcCount; k += 1) {
          const s = baseS + k * 5.0;
          if (branchId !== 'main' && s >= length - 8) break;
          if (
            hasObstacleNear(branchId, s, 12) ||
            inOpenChasm(branchId, s) ||
            isInOpeningSafeZone(branchId, s)
          ) {
            continue;
          }
          const frame = this.graph.sample(branchId, s);
          const gold = isGoldArc && k === Math.floor(arcCount / 2);
          const chosenSpec = gold ? goldSpec : spec;
          const batchKey = gold ? 'gold' : `${frame.zone}`;

          pendingFish.push({
            pos: new THREE.Vector3(
              frame.pos[0] + frame.right[0] * lane,
              frame.pos[1] + 1.05 + (gold ? 0.35 : 0),
              frame.pos[2] + frame.right[2] * lane,
            ),
            phase: rng() * Math.PI * 2,
            gold,
            batchKey,
            spec: chosenSpec,
          });
        }
      }
    };

    scatterFishAlong('main', this.graph.mainLength, 70);
    for (const branch of this.graph.getBranches()) {
      scatterFishAlong(branch.id, branch.totalLength, 44);
    }

    const grouped = new Map<string, PendingFish[]>();
    for (const item of pendingFish) {
      const bucket = grouped.get(item.batchKey);
      if (bucket) bucket.push(item);
      else grouped.set(item.batchKey, [item]);
    }

    for (const [batchKey, list] of grouped) {
      const first = list[0];
      if (!first) continue;
      const geo = this.track(buildFish(first.spec.body, first.spec.fin, first.spec.form));
      const mat = first.spec.glow ? this.glowMat : this.litMat;
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      mesh.frustumCulled = false;
      this.fishBatches.set(batchKey, mesh);
      this.group.add(mesh);

      for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        if (!entry) continue;
        this.fishItems.push({
          basePos: entry.pos.clone(),
          pos: entry.pos,
          phase: entry.phase,
          gold: entry.gold,
          batchKey,
          instanceIndex: i,
          magnetized: false,
          collected: false,
          collectedAt: -1,
          pop: 0,
        });
      }
    }

    // 2. All 16 unique zone tokens (nudged onto solid deck if default midpoint sits inside an open chasm or opening safe zone)
    for (const zone of this.graph.getZones()) {
      const tokenDef = ZONE_TOKENS[zone.slug];
      let tokenS = zone.startS + (zone.endS - zone.startS) * 0.52;
      if (inOpenChasm('main', tokenS) || isInOpeningSafeZone('main', tokenS)) {
        tokenS = zone.startS + (zone.endS - zone.startS) * 0.68;
      }
      if (inOpenChasm('main', tokenS) || isInOpeningSafeZone('main', tokenS)) {
        tokenS = zone.startS + (zone.endS - zone.startS) * 0.78;
      }
      const frame = this.graph.sample('main', tokenS);
      const geo = this.track(buildToken(tokenDef.kind));
      const mesh = new THREE.Mesh(geo, this.glowMat);
      const pos = new THREE.Vector3(frame.pos[0], frame.pos[1] + 1.55, frame.pos[2]);
      mesh.position.copy(pos);
      mesh.rotation.order = 'YXZ';
      mesh.scale.setScalar(1.35);
      this.group.add(mesh);

      this.tokenItems.push({
        meta: { slug: zone.slug, kind: tokenDef.kind, name: tokenDef.name },
        pos,
        mesh,
        collected: false,
        pop: 0,
      });
    }

    // 3. Classic power-ups: Bolt (boost refill), Chili (fever), Rocket (super blast), Magnet (fish pull)
    const powerupGeos: Readonly<Record<PowerupKind, THREE.BufferGeometry>> = {
      bolt: this.track(buildBolt()),
      chili: this.track(buildChili()),
      rocket: this.track(buildRocket()),
      magnet: this.track(buildMagnet()),
    };
    const powerupScales: Readonly<Record<PowerupKind, number>> = {
      bolt: 1.15,
      chili: 1.45,
      rocket: 1.5,
      magnet: 1.4,
    };

    const placePowerup = (
      kind: PowerupKind,
      branchId: string,
      s: number,
      laneRatio: number,
    ): void => {
      if (
        hasObstacleNear(branchId, s, 14) ||
        inOpenChasm(branchId, s) ||
        isInOpeningSafeZone(branchId, s)
      ) {
        return;
      }
      const frame = this.graph.sample(branchId, s);
      if (frame.surface === 'launch') return;
      const offset = laneRatio * Math.max(1.2, frame.width * 0.3);
      const pos = new THREE.Vector3(
        frame.pos[0] + frame.right[0] * offset,
        frame.pos[1] + 1.35,
        frame.pos[2] + frame.right[2] * offset,
      );
      const mesh = new THREE.Mesh(powerupGeos[kind], this.glowMat);
      const baseScale = powerupScales[kind];
      mesh.position.copy(pos);
      mesh.rotation.order = 'YXZ';
      mesh.scale.setScalar(baseScale);
      this.group.add(mesh);
      this.powerupItems.push({
        kind,
        pos,
        mesh,
        phase: rng() * Math.PI * 2,
        baseScale,
        collected: false,
        collectedAt: -1,
        pop: 0,
      });
    };

    const zonePowerupCycle: readonly PowerupKind[] = ['chili', 'magnet', 'rocket', 'bolt'];
    for (const zone of this.graph.getZones()) {
      const len = zone.endS - zone.startS;
      const side = zone.index % 2 === 0 ? 1 : -1;
      const primary = zonePowerupCycle[zone.index % zonePowerupCycle.length] ?? 'chili';
      const secondary = zonePowerupCycle[(zone.index + 2) % zonePowerupCycle.length] ?? 'rocket';
      placePowerup(primary, 'main', zone.startS + len * 0.22, -0.72 * side);
      placePowerup(secondary, 'main', zone.startS + len * 0.54, 0.72 * side);
      placePowerup('bolt', 'main', zone.startS + len * 0.82, -0.58 * side);
    }
    for (const branch of this.graph.getBranches()) {
      placePowerup('chili', branch.id, branch.totalLength * 0.22, 0.42);
      placePowerup('rocket', branch.id, branch.totalLength * 0.54, 0);
      placePowerup('magnet', branch.id, branch.totalLength * 0.78, -0.42);
    }

    // 4. Boost pads & bouncy springs (centered on z=0 so visual mesh & hitbox align 100%)
    const PAD_LENGTH = 5.6;
    const SPRING_LENGTH = 3.4;
    const padGeo = this.track(buildPad(PAD_LENGTH, 2.8));
    padGeo.translate(0, 0, PAD_LENGTH * 0.5);
    const springGeo = this.track(buildSpring(SPRING_LENGTH, 3.0));
    springGeo.translate(0, 0, SPRING_LENGTH * 0.5);

    const placedSprings: Array<{
      readonly branchId: string;
      readonly s: number;
      readonly y: number;
    }> = [];
    const placedPads: Array<{
      readonly branchId: string;
      readonly s: number;
      readonly zoneIndex: number;
    }> = [];

    const placePad = (branchId: string, s: number, zoneIndex: number): void => {
      if (
        hasObstacleNear(branchId, s, 14) ||
        inOpenChasm(branchId, s) ||
        isInOpeningSafeZone(branchId, s)
      ) {
        return;
      }
      const frame = this.graph.sample(branchId, s);
      if (frame.surface === 'launch') return;
      const mesh = new THREE.Mesh(padGeo, this.glowMat);
      mesh.position.set(
        frame.pos[0] + frame.up[0] * 0.08,
        frame.pos[1] + frame.up[1] * 0.08,
        frame.pos[2] + frame.up[2] * 0.08,
      );
      alignToRoadFrame(mesh, frame);
      this.group.add(mesh);
      placedPads.push({ branchId, s, zoneIndex });
      this.padItems.push({
        pos: new THREE.Vector3(frame.pos[0], frame.pos[1], frame.pos[2]),
        radiusSq: 3.1 * 3.1,
        cooldown: 0,
      });
    };

    const placeSpring = (
      branchId: string,
      s: number,
      allowLaunch = false,
      addAutoArc = true,
      registerTrigger = true,
    ): void => {
      if (!allowLaunch && hasObstacleNear(branchId, s, 14)) return;
      const frame = this.graph.sample(branchId, s);
      if (frame.surface === 'tunnel' || (!allowLaunch && frame.surface === 'launch')) return;
      const mesh = new THREE.Mesh(springGeo, this.litMat);
      mesh.position.set(
        frame.pos[0] + frame.up[0] * 0.05,
        frame.pos[1] + frame.up[1] * 0.05,
        frame.pos[2] + frame.up[2] * 0.05,
      );
      alignToRoadFrame(mesh, frame);
      this.group.add(mesh);
      if (addAutoArc) {
        placedSprings.push({ branchId, s, y: frame.pos[1] });
      }
      if (registerTrigger) {
        this.springItems.push({
          pos: new THREE.Vector3(frame.pos[0], frame.pos[1], frame.pos[2]),
          radiusSq: 2.8 * 2.8,
          cooldown: 0,
        });
      }
    };

    for (const zone of this.graph.getZones()) {
      const len = zone.endS - zone.startS;
      placePad('main', zone.startS + len * 0.68, zone.index);
      if (zone.index % 2 === 1 && zone.slug !== 'cave') {
        placeSpring('main', zone.startS + len * 0.44);
      }
    }
    // Place a gleaming visible spring pad on EVERY authored ramp feature so zero phantom jumps exist!
    for (const feat of this.graph.getGlideFeatures()) {
      if (feat.kind === 'ramp') {
        placeSpring(feat.branchId, feat.s, true, false, false);
      }
    }
    for (const branch of this.graph.getBranches()) {
      placePad(branch.id, branch.totalLength * 0.28, -1);
    }

    // 5. Pre-compute & place ALL golden wind rings before map load completes (no runtime pop-in!)
    this.ringGeo = this.track(buildRing());
    const ringGeo = this.ringGeo;

    const addPrecomputedRing = (
      branchId: string,
      s: number,
      lateralX: number,
      worldY: number,
    ): void => {
      const frame = this.graph.sample(branchId, s);
      if (frame.surface === 'tunnel') return;
      const clampedX = Math.max(-frame.width * 0.34, Math.min(frame.width * 0.34, lateralX));
      // Ring outer radius is 1.61m + ±0.22m bob -> centerY >= ground + 2.22m guarantees >= 0.39m road clearance
      const pos = new THREE.Vector3(
        frame.pos[0] + frame.right[0] * clampedX,
        Math.max(frame.pos[1] + 2.22, worldY),
        frame.pos[2] + frame.right[2] * clampedX,
      );
      const mesh = new THREE.Mesh(ringGeo, this.glowMat);
      mesh.position.copy(pos);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.set(frame.pitch * 0.4, frame.yaw, 0);
      this.group.add(mesh);
      this.ringItems.push({
        pos,
        yaw: frame.yaw,
        pitch: frame.pitch,
        phase: this.ringItems.length * 0.7,
        mesh,
        collected: false,
        collectedAt: -1,
        pop: 0,
      });
    };

    const addJumpArcRings = (
      branchId: string,
      startS: number,
      startY: number,
      launchVy: number,
      cruiseSpeed: number,
      count: number,
    ): void => {
      const gravity = 19;
      const flightTime = Math.max(0.95, (2 * launchVy) / gravity);
      for (let k = 0; k < count; k += 1) {
        const frac = (k + 1) / (count + 1);
        const t = frac * flightTime;
        const ds = cruiseSpeed * t;
        const arcY = startY + launchVy * t - 0.5 * gravity * t * t;
        const stepped = this.graph.stepBranch(branchId, startS, ds, 0);
        addPrecomputedRing(stepped.branchId, stepped.s, stepped.lateralX, arcY + 0.85);
      }
    };

    // 5a. Pre-place parabolic jump arcs over every bouncy spring pad (matched to calm 22.5 m/s dash)
    for (const sp of placedSprings) {
      addJumpArcRings(sp.branchId, sp.s, sp.y, 13.5, 22, 3);
    }

    // 5b. Pre-place jump arcs & sky ribbons for authored spline glideFeatures (ramps & ring_arcs)
    const rampFeats = this.graph.getGlideFeatures().filter((f) => f.kind === 'ramp');
    for (const feat of this.graph.getGlideFeatures()) {
      if (feat.kind === 'ramp') {
        const launchVy = Math.max(9.8, Math.min(14.5, feat.lift * 1.05));
        const rampFrame = this.graph.sample(feat.branchId, feat.s);
        addJumpArcRings(feat.branchId, feat.s, rampFrame.pos[1], launchVy, 22.5, 3);
      } else if (feat.kind === 'ring_arc') {
        // Avoid duplicating/overlapping static rings right on top of a broken-bridge ramp parabola
        const overlapsRamp = rampFeats.some(
          (rf) =>
            rf.branchId === feat.branchId &&
            (feat.branchId === 'main'
              ? Math.abs(this.graph.signedDeltaMain(feat.s, rf.s)) < 26
              : Math.abs(feat.s - rf.s) < 26),
        );
        if (overlapsRamp) continue;
        const lift = Math.max(1.85, Math.min(4.2, feat.lift * 0.7));
        for (const offsetS of [-14, 0, 14]) {
          const stepped = this.graph.stepBranch(feat.branchId, feat.s, offsetS, 0);
          const f = this.graph.sample(stepped.branchId, stepped.s);
          addPrecomputedRing(stepped.branchId, stepped.s, 0, f.pos[1] + lift);
        }
      }
    }

    // 5c. Pre-place crisp low-altitude sprint ring ribbons after every 2nd zone's boost pad
    for (const pad of placedPads) {
      if (pad.zoneIndex >= 0 && pad.zoneIndex % 2 !== 0) continue;
      for (let k = 0; k < 3; k += 1) {
        const stepped = this.graph.stepBranch(pad.branchId, pad.s, 22 + k * 18, 0);
        if (hasObstacleNear(stepped.branchId, stepped.s, 10)) continue;
        const f = this.graph.sample(stepped.branchId, stepped.s);
        addPrecomputedRing(stepped.branchId, stepped.s, 0, f.pos[1] + 1.45);
      }
    }
  }

  /**
   * Downward raycast against loaded `Island_Terrain` meshes to ground procedural landmarks
   * cleanly and reject steep cliff slopes (`normalY < 0.83` ≈ 34 deg).
   */
  private raycastTerrainDown(
    x: number,
    z: number,
  ): { readonly y: number; readonly normalY: number } | null {
    if (this.terrainMeshes.length === 0) return null;
    this.rayOrigin.set(x, 380, z);
    this.groundRaycaster.set(this.rayOrigin, this.downDir);
    this.groundRaycaster.near = 0.5;
    this.groundRaycaster.far = 500;

    const hits = this.groundRaycaster.intersectObjects(this.terrainMeshes, false);
    const first = hits[0];
    if (!first) return null;

    let normalY = 1;
    if (first.face) {
      this.normalMatrix.getNormalMatrix(first.object.matrixWorld);
      this.worldNormal.copy(first.face.normal).applyMatrix3(this.normalMatrix).normalize();
      normalY = this.worldNormal.y;
    }
    return { y: first.point.y, normalY };
  }

  /**
   * Restore iconic original scene craft: 16 terrain-anchored zone entrance gates, flying flocks,
   * drifting clouds, 4-layer Cloudbridge mist, and raycast-grounded signature zone landmarks.
   */
  private buildLivingScenery(): void {
    if (this.livingSceneryBuilt) return;
    this.livingSceneryBuilt = true;
    const rng = mulberry32(20261216);

    for (const mesh of this.terrainMeshes) {
      mesh.updateMatrixWorld(true);
    }

    // 1. Signature off-road zone landmarks (props.ts), raycast-grounded against Island_Terrain & slope-filtered
    const hasTerrainRaycast = this.terrainMeshes.length > 0;
    const propShapeCache = new Map<PropKind, ReturnType<typeof buildProp>>();
    const getPropShape = (kind: PropKind) => {
      let cached = propShapeCache.get(kind);
      if (!cached) {
        cached = buildProp(kind);
        if (cached.lit) this.track(cached.lit);
        if (cached.glow) this.track(cached.glow);
        propShapeCache.set(kind, cached);
      }
      return cached;
    };

    for (const zone of this.graph.getZones()) {
      const specs = ZONE_LANDMARKS[zone.slug];
      if (!specs) continue;
      const len = zone.endS - zone.startS;

      for (const spec of specs) {
        const shape = getPropShape(spec.kind);
        for (let i = 0; i < spec.count; i += 1) {
          const frac = (i + 0.5) / spec.count;
          const s = zone.startS + len * (0.1 + frac * 0.8);
          const frame = this.graph.sample('main', s);
          if (frame.surface === 'launch' || frame.surface === 'bridge') continue;

          const side: -1 | 1 = spec.side ?? (i % 2 === 0 ? -1 : 1);
          const lateral =
            side * Math.max(frame.width * 0.5 + 3.4, spec.offset + (rng() - 0.5) * 2.2);
          const px = frame.pos[0] + frame.right[0] * lateral;
          const pz = frame.pos[2] + frame.right[2] * lateral;

          let py = frame.pos[1] + (spec.liftY ?? 0);
          if (spec.seaLevel) {
            py = 0.05;
          } else if ((spec.liftY ?? 0) <= 0) {
            // Reject roadside props that would encroach on a parallel Y-branch or tight loop-back bend
            if (this.graph.isPointNearAnyRoad(px, py, pz, 2.2, s)) continue;
            if (hasTerrainRaycast) {
              const hit = this.raycastTerrainDown(px, pz);
              // Reject missing hits, underwater dips, or steep cliffs (slope > 34 deg)
              if (!hit || hit.normalY < 0.83 || hit.y < -0.3) continue;
              // Sink 0.45m cleanly into terrain so zero corners or roots ever float
              py = hit.y - 0.45;
            }
          } else if ((spec.liftY ?? 0) > 0 && hasTerrainRaycast) {
            // Ensure airborne kites & lanterns clear steep hillsides (never hover pinned against/inside a mountain)
            const hit = this.raycastTerrainDown(px, pz);
            if (hit) {
              if (hit.y > frame.pos[1] + 9.0) continue;
              py = Math.max(py, hit.y + Math.max(10.0, (spec.liftY ?? 12) * 0.75));
            }
          }

          const group = new THREE.Group();
          group.position.set(px, py, pz);
          if (spec.faceRoad) {
            group.rotation.y = frame.yaw + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
            group.scale.setScalar(spec.scale * (0.9 + rng() * 0.2));
          } else {
            group.rotation.y = rng() * Math.PI * 2;
            group.scale.setScalar(spec.scale * (0.9 + rng() * 0.2));
          }

          if (shape.lit) {
            const litMesh = new THREE.Mesh(shape.lit, this.litMat);
            litMesh.castShadow = !spec.seaLevel && (spec.liftY ?? 0) <= 2;
            litMesh.receiveShadow = true;
            group.add(litMesh);
          }
          if (shape.glow) {
            group.add(new THREE.Mesh(shape.glow, this.glowMat));
          }
          this.group.add(group);

          // Animate floating sea/sky accents & wind-swaying banners
          if (
            spec.kind === 'sailboat' ||
            spec.kind === 'sailboatLit' ||
            spec.kind === 'kite' ||
            spec.kind === 'lanternFloat'
          ) {
            this.livingProps.push({
              group,
              kind: 'float',
              baseY: py,
              baseRotY: group.rotation.y,
              phase: rng() * Math.PI * 2,
            });
          } else if (spec.kind === 'flagRed' || spec.kind === 'flagBlue') {
            this.livingProps.push({
              group,
              kind: 'sway',
              baseY: py,
              baseRotY: group.rotation.y,
              phase: rng() * Math.PI * 2,
            });
          }
        }
      }
    }

    // 3. Animated flying bird / gull / eagle / bat flocks
    const flockAssignments: ReadonlyArray<{
      readonly zone: ZoneSlug;
      readonly kind: FlockKind;
      readonly lift: number;
    }> = [
      { zone: 'beach', kind: 'gulls', lift: 22 },
      { zone: 'palm', kind: 'gulls', lift: 24 },
      { zone: 'creek', kind: 'gulls', lift: 20 },
      { zone: 'flower', kind: 'birds', lift: 26 },
      { zone: 'sakura', kind: 'birds', lift: 24 },
      { zone: 'balloon', kind: 'birds', lift: 32 },
      { zone: 'autumn', kind: 'birds', lift: 26 },
      { zone: 'canyon', kind: 'eagles', lift: 34 },
      { zone: 'cloudbridge', kind: 'eagles', lift: 28 },
      { zone: 'dawn', kind: 'eagles', lift: 32 },
      { zone: 'cave', kind: 'bats', lift: 5.5 },
    ];

    const birdsByKind = new Map<FlockKind, BirdAgent[]>();
    for (let f = 0; f < flockAssignments.length; f += 1) {
      const entry = flockAssignments[f];
      if (!entry) continue;
      const zone = this.graph.findZoneBySlug(entry.zone);
      if (!zone) continue;
      const spec = FLOCK_SPECS[entry.kind];
      const frame = this.graph.sample('main', (zone.startS + zone.endS) * 0.5);
      const count = spec.count[0] + Math.floor(rng() * (spec.count[1] - spec.count[0] + 1));
      const list = birdsByKind.get(entry.kind) ?? [];
      for (let k = 0; k < count; k += 1) {
        const rank = Math.ceil(k / 2);
        list.push({
          x: frame.pos[0],
          y: frame.pos[1] + entry.lift + (rng() - 0.5) * 3,
          z: frame.pos[2],
          size: 1.05 + rng() * 0.45,
          phase: f * 2.1 + rng() * 0.5,
          back: rank * spec.gap,
          side: (k % 2 ? 1 : -1) * rank * spec.gap * 0.7,
          beat: k * 1.3 + f,
        });
      }
      birdsByKind.set(entry.kind, list);
    }

    for (const [kind, birds] of birdsByKind) {
      if (birds.length === 0) continue;
      const shape = buildBird(kind);
      this.track(shape.body);
      this.track(shape.wing);
      const birdMaterial = kind === 'bats' ? this.litMat : this.birdMat;
      const bodies = new THREE.InstancedMesh(shape.body, birdMaterial, birds.length);
      const wings = new THREE.InstancedMesh(shape.wing, birdMaterial, birds.length * 2);
      bodies.frustumCulled = false;
      wings.frustumCulled = false;
      this.group.add(bodies, wings);
      this.flocks.push({ spec: FLOCK_SPECS[kind], bodies, wings, birds });
    }

    // 4. 4-layer Cloudbridge & Alpine snow-mist valley clouds spanning high mountain valleys
    const cbZone = this.graph.findZoneBySlug('cloudbridge') ?? this.graph.getZones()[0];
    if (cbZone) {
      const cbMid = this.graph.sample('main', (cbZone.startS + cbZone.endS) * 0.5);
      this.mistCenter.set(cbMid.pos[0], Math.max(2, cbMid.pos[1] - 36), cbMid.pos[2]);
    }
    const mistTex = this.track(createMistTexture());
    const mistGeo = this.track(new THREE.PlaneGeometry(980, 980));
    mistGeo.rotateX(-Math.PI / 2);

    for (let k = 0; k < MIST_LAYERS.length; k += 1) {
      const layer = MIST_LAYERS[k];
      if (!layer) continue;
      const texClone = this.track(mistTex.clone());
      texClone.needsUpdate = true;
      texClone.repeat.set(layer[2], layer[2]);
      const mat = this.track(
        new THREE.MeshBasicMaterial({
          map: texClone,
          color: 0xe6eff5,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(mistGeo, mat);
      mesh.position.set(this.mistCenter.x, this.mistCenter.y + layer[0], this.mistCenter.z);
      this.group.add(mesh);
      this.mistMeshes.push(mesh);
    }

    // 4b. High-altitude slow-drifting stratiform cloud bands (Y = 258m & 316m, safely above 204m peaks!)
    const stratAltitudes = [
      { y: 258, radius: 760, bandH: 34, repeatX: 7, opacity: 0.22 },
      { y: 316, radius: 920, bandH: 42, repeatX: 5, opacity: 0.16 },
    ] as const;
    for (const band of stratAltitudes) {
      const bandGeo = this.track(
        new THREE.CylinderGeometry(band.radius * 0.92, band.radius, band.bandH, 40, 1, true),
      );
      const bandTex = this.track(mistTex.clone());
      bandTex.needsUpdate = true;
      bandTex.repeat.set(band.repeatX, 1);
      const bandMat = this.track(
        new THREE.MeshBasicMaterial({
          map: bandTex,
          color: 0xf6f9ff,
          transparent: true,
          opacity: band.opacity,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        }),
      );
      const bandMesh = new THREE.Mesh(bandGeo, bandMat);
      bandMesh.position.set(this.mistCenter.x, band.y, this.mistCenter.z);
      bandMesh.frustumCulled = false;
      this.group.add(bandMesh);
      this.stratiformClouds.push(bandMesh);
    }

    // 5. Outer Shipping Channel: 3 slow-cruising vessels with foam wakes + 6 bobbing navigation buoys
    const span = this.graph.data.islandSpanMeters;
    const orbitRx = Math.max(460, span[0] * 0.56);
    const orbitRz = Math.max(440, span[1] * 0.56);
    const sailShape = getPropShape('sailboat');
    const sailLitShape = getPropShape('sailboatLit');
    const wakeGeo = this.track(new THREE.PlaneGeometry(4.4, 15.0));
    wakeGeo.rotateX(-Math.PI * 0.5);
    wakeGeo.translate(0, 0.06, 6.2);
    const wakeMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xf2fbff,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    const vesselPhases = [0.18, 2.28, 4.35] as const;
    for (let v = 0; v < vesselPhases.length; v += 1) {
      const useLit = v === 2;
      const vShape = useLit ? sailLitShape : sailShape;
      const vesselGroup = new THREE.Group();
      const hullGroup = new THREE.Group();
      hullGroup.scale.setScalar(2.45 + v * 0.22);
      if (vShape.lit) {
        const m = new THREE.Mesh(vShape.lit, this.litMat);
        m.receiveShadow = true;
        hullGroup.add(m);
      }
      if (vShape.glow) {
        hullGroup.add(new THREE.Mesh(vShape.glow, this.glowMat));
      }
      const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
      wakeMesh.renderOrder = 2;
      vesselGroup.add(hullGroup, wakeMesh);
      this.group.add(vesselGroup);
      this.channelVessels.push({
        group: vesselGroup,
        centerX: 0,
        centerZ: 0,
        radiusX: orbitRx + v * 36,
        radiusZ: orbitRz + v * 32,
        angularSpeed: (v % 2 === 0 ? 1 : -1) * (0.0085 + v * 0.0012),
        phase: vesselPhases[v] ?? 0,
      });
    }

    const buoyBodyGeo = this.track(new THREE.CylinderGeometry(0.42, 0.65, 1.35, 10));
    const buoyTipGeo = this.track(new THREE.SphereGeometry(0.24, 10, 8));
    const buoyBodyMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd94e34, roughness: 0.58, metalness: 0.12 }),
    );
    const buoyTipMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffdf7a }));
    for (let b = 0; b < 6; b += 1) {
      const ang = (b / 6) * Math.PI * 2 + 0.35;
      const bx = Math.cos(ang) * (orbitRx - 54);
      const bz = Math.sin(ang) * (orbitRz - 50);
      if (hasTerrainRaycast) {
        const hit = this.raycastTerrainDown(bx, bz);
        if (hit && hit.y > -1.5) continue;
      }
      const buoyGroup = new THREE.Group();
      buoyGroup.position.set(bx, 0.05, bz);
      const body = new THREE.Mesh(buoyBodyGeo, buoyBodyMat);
      body.position.y = 0.45;
      const tip = new THREE.Mesh(buoyTipGeo, buoyTipMat);
      tip.position.y = 1.25;
      buoyGroup.add(body, tip);
      this.group.add(buoyGroup);
      this.livingProps.push({
        group: buoyGroup,
        kind: 'float',
        baseY: 0.05,
        baseRotY: ang,
        phase: b * 1.15,
      });
    }
  }

  /** Reset collected collectibles (e.g., on new session), clearing the immediate opening corridor around `safeSpawnS`. */
  resetCollectibles(keepTokens = false, safeSpawnS?: number): void {
    this.nextRespawnCheckTime = 0;
    const openingWaypoints: Array<readonly [number, number]> = [];
    if (safeSpawnS !== undefined) {
      for (let ds = -24; ds <= 34; ds += 4) {
        const f = this.graph.sample('main', safeSpawnS + ds);
        openingWaypoints.push([f.pos[0], f.pos[2]]);
      }
    }
    const inOpeningCorridor = (x: number, z: number): boolean => {
      for (const [wx, wz] of openingWaypoints) {
        const dx = x - wx;
        const dz = z - wz;
        if (dx * dx + dz * dz <= 9.5 * 9.5) return true;
      }
      return false;
    };

    for (const ring of this.ringItems) {
      const clearStart = inOpeningCorridor(ring.pos.x, ring.pos.z);
      ring.collected = clearStart;
      ring.collectedAt = clearStart ? this.lastSimTime : -1;
      ring.pop = clearStart ? 1 : 0;
      ring.mesh.visible = !clearStart;
      ring.mesh.scale.setScalar(1);
    }
    for (const fish of this.fishItems) {
      const clearStart = inOpeningCorridor(fish.basePos.x, fish.basePos.z);
      fish.magnetized = false;
      fish.collected = clearStart;
      fish.collectedAt = clearStart ? this.lastSimTime : -1;
      fish.pop = clearStart ? 1 : 0;
      fish.pos.copy(fish.basePos);
    }
    for (const item of this.powerupItems) {
      const clearStart = inOpeningCorridor(item.pos.x, item.pos.z);
      item.collected = clearStart;
      item.collectedAt = clearStart ? this.lastSimTime : -1;
      item.pop = clearStart ? 1 : 0;
      item.mesh.visible = !clearStart;
      item.mesh.position.copy(item.pos);
      item.mesh.scale.setScalar(item.baseScale);
    }
    if (!keepTokens) {
      for (const token of this.tokenItems) {
        token.collected = false;
        token.pop = 0;
        token.mesh.visible = true;
        token.mesh.position.copy(token.pos);
        token.mesh.scale.setScalar(1.35);
      }
    }
    for (const pad of this.padItems) pad.cooldown = 0;
    for (const spring of this.springItems) spring.cooldown = 0;
    for (const ob of this.obstacleItems) {
      const clearStart = inOpeningCorridor(ob.homePos.x, ob.homePos.z);
      ob.hit = clearStart;
      ob.hitAt = clearStart ? this.lastSimTime : -1;
      ob.settled = clearStart;
      ob.vel.set(0, 0, 0);
      ob.topplePitch = 0;
      ob.topplePitchVel = 0;
      ob.yawSpin = 0;
      ob.yawSpinVel = 0;
      ob.group.visible = !clearStart;
      ob.group.position.copy(ob.homePos);
      ob.group.quaternion.copy(ob.homeQuat);
      ob.group.scale.setScalar(1);
    }
  }

  /**
   * Progressive behind-rider respawn on closed loops (Lap 2+): silently refreshes fish, power-ups,
   * wind rings & barricades far behind the rider while keeping the 16 unique zone tokens one-time.
   */
  private respawnCollectiblesFarBehind(
    riderPos: readonly [number, number, number],
    time: number,
  ): void {
    const isClosed = this.graph.isMainClosed();
    if (!isClosed || time < this.nextRespawnCheckTime) return;
    this.nextRespawnCheckTime = time + 0.5;

    const rx = riderPos[0];
    const rz = riderPos[2];

    for (const fish of this.fishItems) {
      if (
        fish.collected &&
        shouldRespawnClosedLoopItem(
          isClosed,
          fish.collectedAt,
          time,
          fish.basePos.x,
          fish.basePos.z,
          rx,
          rz,
        )
      ) {
        fish.collected = false;
        fish.collectedAt = -1;
        fish.magnetized = false;
        fish.pop = 0;
        fish.pos.copy(fish.basePos);
      }
    }

    for (const item of this.powerupItems) {
      if (
        item.collected &&
        shouldRespawnClosedLoopItem(
          isClosed,
          item.collectedAt,
          time,
          item.pos.x,
          item.pos.z,
          rx,
          rz,
        )
      ) {
        item.collected = false;
        item.collectedAt = -1;
        item.pop = 0;
        item.mesh.visible = true;
        item.mesh.position.copy(item.pos);
        item.mesh.scale.setScalar(item.baseScale);
      }
    }

    for (const ring of this.ringItems) {
      if (
        ring.collected &&
        shouldRespawnClosedLoopItem(
          isClosed,
          ring.collectedAt,
          time,
          ring.pos.x,
          ring.pos.z,
          rx,
          rz,
        )
      ) {
        ring.collected = false;
        ring.collectedAt = -1;
        ring.pop = 0;
        ring.mesh.visible = true;
        ring.mesh.scale.setScalar(1);
      }
    }

    for (const ob of this.obstacleItems) {
      if (
        ob.hit &&
        shouldRespawnClosedLoopItem(isClosed, ob.hitAt, time, ob.homePos.x, ob.homePos.z, rx, rz)
      ) {
        ob.hit = false;
        ob.hitAt = -1;
        ob.settled = false;
        ob.vel.set(0, 0, 0);
        ob.topplePitch = 0;
        ob.topplePitchVel = 0;
        ob.yawSpin = 0;
        ob.yawSpinVel = 0;
        ob.group.visible = true;
        ob.group.position.copy(ob.homePos);
        ob.group.quaternion.copy(ob.homeQuat);
        ob.group.scale.setScalar(1);
      }
    }
  }

  /**
   * Check proximity pickups, magnet fish pull, boost pads, bouncy springs & playful barricades.
   */
  collectNear(
    riderPos: readonly [number, number, number],
    riderRight: readonly [number, number, number],
    riderTan: readonly [number, number, number],
    riderSpeed: number,
    magnetActive: boolean,
    dt: number,
  ): PickupEvents {
    let fish = 0;
    let goldFish = 0;
    let rings = 0;
    let bolts = 0;
    let chilis = 0;
    let rockets = 0;
    let magnets = 0;
    let padHit = false;
    let springHit = false;
    let obstacleSide = 0;
    const tokens: ZoneTokenMeta[] = [];

    const rx = riderPos[0];
    const ry = riderPos[1] + 1.1;
    const rz = riderPos[2];

    const leadX = rx + riderTan[0] * 0.65;
    const leadZ = rz + riderTan[2] * 0.65;
    const pullDt = Math.min(dt, 0.05);
    const closingSpeed = Math.max(28, riderSpeed + 26);

    for (const item of this.fishItems) {
      if (item.collected) continue;
      let dx = item.pos.x - rx;
      let dy = item.pos.y - ry;
      let dz = item.pos.z - rz;
      let distSq = dx * dx + dy * dy + dz * dz;

      if (magnetActive && distSq <= MAGNET_RADIUS_SQ) {
        item.magnetized = true;
      }

      if (item.magnetized) {
        if (distSq > MAGNET_RADIUS_SQ * 4.5) {
          item.magnetized = false;
          item.pos.copy(item.basePos);
        } else {
          const tx = leadX - item.pos.x;
          const ty = ry - item.pos.y;
          const tz = leadZ - item.pos.z;
          const tDist = Math.hypot(tx, ty, tz);
          if (tDist > 0.001) {
            const step = Math.min(tDist, closingSpeed * pullDt);
            const inv = step / tDist;
            item.pos.x += tx * inv;
            item.pos.y += ty * inv;
            item.pos.z += tz * inv;
          }
          dx = item.pos.x - rx;
          dy = item.pos.y - ry;
          dz = item.pos.z - rz;
          distSq = dx * dx + dy * dy + dz * dz;
        }
      }

      const reachSq = item.magnetized ? MAGNET_PICK_REACH_SQ : FISH_REACH_SQ;
      if (distSq <= reachSq) {
        item.magnetized = false;
        item.collected = true;
        item.collectedAt = this.lastSimTime;
        item.pop = 0.001;
        if (item.gold) goldFish += 1;
        else fish += 1;
      }
    }

    for (const item of this.powerupItems) {
      if (item.collected) continue;
      const dx = item.pos.x - rx;
      const dy = item.pos.y - ry;
      const dz = item.pos.z - rz;
      if (dx * dx + dy * dy + dz * dz <= POWERUP_REACH_SQ) {
        item.collected = true;
        item.collectedAt = this.lastSimTime;
        item.pop = 0.001;
        if (item.kind === 'bolt') bolts += 1;
        else if (item.kind === 'chili') chilis += 1;
        else if (item.kind === 'rocket') rockets += 1;
        else magnets += 1;
      }
    }

    for (const ring of this.ringItems) {
      if (ring.collected) continue;
      const dx = ring.pos.x - rx;
      const dy = ring.pos.y - ry;
      const dz = ring.pos.z - rz;
      if (dx * dx + dy * dy + dz * dz <= RING_REACH_SQ) {
        ring.collected = true;
        ring.collectedAt = this.lastSimTime;
        ring.pop = 0.001;
        rings += 1;
      }
    }

    for (const token of this.tokenItems) {
      if (token.collected) continue;
      const dx = token.pos.x - rx;
      const dy = token.pos.y - ry;
      const dz = token.pos.z - rz;
      if (dx * dx + dy * dy + dz * dz <= TOKEN_REACH_SQ) {
        token.collected = true;
        token.pop = 0.001;
        tokens.push(token.meta);
      }
    }

    for (const pad of this.padItems) {
      if (pad.cooldown > 0) {
        pad.cooldown = Math.max(0, pad.cooldown - dt);
        continue;
      }
      const dx = pad.pos.x - rx;
      const dy = pad.pos.y - riderPos[1];
      const dz = pad.pos.z - rz;
      if (dx * dx + dz * dz <= pad.radiusSq && Math.abs(dy) < 1.8) {
        pad.cooldown = 3.0;
        padHit = true;
      }
    }

    for (const spring of this.springItems) {
      if (spring.cooldown > 0) {
        spring.cooldown = Math.max(0, spring.cooldown - dt);
        continue;
      }
      const dx = spring.pos.x - rx;
      const dy = spring.pos.y - riderPos[1];
      const dz = spring.pos.z - rz;
      if (dx * dx + dz * dz <= spring.radiusSq && Math.abs(dy) < 1.6) {
        spring.cooldown = 2.5;
        springHit = true;
      }
    }

    // Playful tumble-away barricades (true oriented box check matching visual 2.8m barricade)
    for (const ob of this.obstacleItems) {
      if (ob.hit) continue;
      const dx = ob.homePos.x - rx;
      const dy = riderPos[1] - ob.homePos.y;
      const dz = ob.homePos.z - rz;
      if (dy >= 0.95 || dy <= -1.0) continue;
      if (dx * dx + dz * dz > OBSTACLE_REACH_SQ) continue;
      const sideDot = dx * riderRight[0] + dz * riderRight[2];
      const alongDot = dx * riderTan[0] + dz * riderTan[2];
      if (Math.abs(sideDot) <= 1.38 && Math.abs(alongDot) <= 0.95) {
        ob.hit = true;
        ob.hitAt = this.lastSimTime;
        ob.settled = false;
        const pushSide = sideDot >= 0 ? -1 : 1;
        obstacleSide = pushSide;
        // Grounded knock-over impulse: slides a few meters forward & topples flat across the road
        const kick = Math.min(11.5, Math.max(4.5, riderSpeed * 0.38));
        ob.vel.set(
          riderTan[0] * kick - riderRight[0] * pushSide * 1.4,
          2.2 + Math.min(1.6, riderSpeed * 0.04),
          riderTan[2] * kick - riderRight[2] * pushSide * 1.4,
        );
        ob.topplePitch = 0;
        ob.topplePitchVel = 7.2 + Math.min(3.5, riderSpeed * 0.08);
        ob.yawSpin = 0;
        ob.yawSpinVel = pushSide * (1.8 + Math.min(1.6, riderSpeed * 0.04));
      }
    }

    return {
      fish,
      goldFish,
      rings,
      bolts,
      chilis,
      rockets,
      magnets,
      tokens,
      padHit,
      springHit,
      obstacleSide,
    };
  }

  /**
   * Raycast from `origin` along unit `dir` up to `maxDist` against `Island_Terrain` and `Island_Cave`.
   * Returns normalized hit fraction in `(0, 1)` when obstructed, or `null` when clear.
   */
  probeCameraClearance(
    origin: readonly [number, number, number],
    dir: readonly [number, number, number],
    maxDist: number,
  ): number | null {
    if (this.collisionMeshes.length === 0 || maxDist <= 0.05) return null;
    this.rayOrigin.set(origin[0], origin[1], origin[2]);
    this.rayDir.set(dir[0], dir[1], dir[2]).normalize();
    this.raycaster.set(this.rayOrigin, this.rayDir);
    this.raycaster.near = 0.25;
    this.raycaster.far = maxDist;

    const hits = this.raycaster.intersectObjects(this.collisionMeshes, false);
    const first = hits[0];
    if (!first || first.distance >= maxDist) return null;
    return first.distance / maxDist;
  }

  probeSegmentClearance(
    pivot: readonly [number, number, number],
    desiredEye: readonly [number, number, number],
  ): number | null {
    const dx = desiredEye[0] - pivot[0];
    const dy = desiredEye[1] - pivot[1];
    const dz = desiredEye[2] - pivot[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 0.1) return null;
    return this.probeCameraClearance(pivot, [dx / dist, dy / dist, dz / dist], dist);
  }

  private updateCompanions(
    kind: CompanionKind,
    riderPos: readonly [number, number, number],
    riderYaw: number,
    speed: number,
    dt: number,
    time: number,
    still: boolean,
    inTunnel: boolean,
  ): void {
    const active = this.companions.find((c) => !c.gone && c.kind === kind);
    for (const c of this.companions) {
      if (c !== active) c.retire();
    }

    this.tmpVec.set(riderPos[0], riderPos[1], riderPos[2]);
    if (!active) {
      const cwYaw = -riderYaw;
      const start = new THREE.Vector3(
        riderPos[0] - Math.sin(cwYaw) * 26,
        riderPos[1] + 10,
        riderPos[2] + Math.cos(cwYaw) * 26,
      );
      const created = new Companion(kind, this.birdMat, this.glowMat, start, this.lamp);
      this.group.add(created.group);
      this.companions.push(created);
    }

    this.lamp.intensity = 0;
    const ceiling = inTunnel ? 5.0 : Number.POSITIVE_INFINITY;
    for (let i = this.companions.length - 1; i >= 0; i -= 1) {
      const item = this.companions[i];
      if (!item) continue;
      item.update(dt, this.tmpVec, -riderYaw, speed, time, still, ceiling);
      if (item.gone) {
        item.dispose();
        this.companions.splice(i, 1);
      }
    }
    // Smooth warm amber-lantern & crystal bounce light inside Crystal Cave / Cliff Tunnels (reusing shared `world.lamp`)
    if (this.tunnelBlend > 0.02) {
      const cavePulse = 0.5 + 0.5 * Math.sin(time * 1.6);
      this.lamp.color.copy(this.caveLanternColor).lerp(this.caveCrystalColor, 0.24 * cavePulse);
      this.lamp.distance = 32;
      this.lamp.decay = 1.4;
      this.lamp.intensity = Math.max(this.lamp.intensity, 16 * this.tunnelBlend);
      this.lamp.position.set(
        riderPos[0] - Math.sin(-riderYaw) * 3.2,
        riderPos[1] + 3.4,
        riderPos[2] - Math.cos(-riderYaw) * 3.2,
      );
    }
  }

  private animateFlocks(time: number): void {
    this.dummy.rotation.order = 'YXZ';
    for (const flock of this.flocks) {
      const { spec } = flock;
      const R = spec.radius;
      const heading = (theta: number) =>
        spec.circle
          ? Math.atan2(R * Math.sin(theta), -R * Math.cos(theta))
          : Math.atan2(-R * Math.cos(theta), -R * Math.cos(2 * theta));

      for (let i = 0; i < flock.birds.length; i += 1) {
        const bird = flock.birds[i];
        if (!bird) continue;
        const theta = (time * spec.speed) / R + bird.phase - bird.back / R;
        const dx = spec.circle ? -R * Math.sin(theta) : R * Math.cos(theta);
        const dz = spec.circle ? R * Math.cos(theta) : R * Math.cos(2 * theta);
        const run = Math.max(0.001, Math.hypot(dx, dz));
        const yaw = heading(theta);
        let turn = heading(theta + 0.06) - yaw;
        if (turn > Math.PI) turn -= Math.PI * 2;
        if (turn < -Math.PI) turn += Math.PI * 2;
        const climb = spec.wave * 0.7 * Math.cos(0.7 * theta);

        this.dummy.position.set(
          bird.x +
            (spec.circle ? R * Math.cos(theta) : R * Math.sin(theta)) -
            (dz / run) * bird.side,
          bird.y + spec.wave * Math.sin(0.7 * theta),
          bird.z +
            (spec.circle ? R * Math.sin(theta) : R * Math.sin(theta) * Math.cos(theta)) +
            (dx / run) * bird.side,
        );
        this.dummy.rotation.set(
          Math.atan2(climb, run),
          yaw,
          Math.max(-0.6, Math.min(0.6, (turn / 0.06) * 0.35)),
        );
        this.dummy.scale.setScalar(bird.size);
        this.dummy.updateMatrix();
        flock.bodies.setMatrixAt(i, this.dummy.matrix);

        const round = (((time * 0.23 + bird.beat * 0.29) % 1) + 1) % 1;
        const power =
          spec.glide <= 0
            ? 1
            : smooth((round - spec.glide) / 0.08) * (1 - smooth((round - 0.92) / 0.08));
        const lift = 0.12 + power * 0.75 * Math.sin(time * spec.flap + bird.beat);
        this.spinMatrix
          .copy(this.dummy.matrix)
          .multiply(this.turnMatrix.makeTranslation(0.1, 0.04, 0))
          .multiply(this.turnMatrix.makeRotationZ(lift));
        flock.wings.setMatrixAt(i * 2, this.spinMatrix);
        this.spinMatrix
          .copy(this.dummy.matrix)
          .multiply(this.turnMatrix.makeTranslation(-0.1, 0.04, 0))
          .multiply(this.turnMatrix.makeRotationZ(-lift))
          .multiply(this.turnMatrix.makeScale(-1, 1, 1));
        flock.wings.setMatrixAt(i * 2 + 1, this.spinMatrix);
      }
      flock.bodies.instanceMatrix.needsUpdate = true;
      flock.wings.instanceMatrix.needsUpdate = true;
    }
    this.dummy.rotation.order = 'XYZ';
  }

  private animateFauna(time: number): void {
    for (const actor of this.faunaActors) {
      const t = time * actor.rate + actor.phase;
      if (actor.kind === 'deer') {
        // Peaceful meadow loop: calm head-down grazing punctuated by alert head-up look-around
        const cycle = (((t * 0.14) % 1) + 1) % 1;
        const alertWindow =
          cycle > 0.68 ? Math.sin(Math.min(1, (cycle - 0.68) / 0.32) * Math.PI) : 0;
        const grazeDip = (1 - alertWindow) * (0.72 + 0.14 * Math.sin(t * 2.1));
        if (actor.head) {
          actor.head.rotation.x = -0.78 * grazeDip + 0.12 * alertWindow;
          actor.head.rotation.y =
            alertWindow > 0.05
              ? Math.sin(t * 1.85 + 0.7) * 0.52 * alertWindow
              : Math.sin(t * 0.65) * 0.12;
        }
      } else if (actor.kind === 'flamingo') {
        if (actor.head) {
          actor.head.rotation.x = -0.14 + Math.sin(t * 1.1) * 0.22;
          actor.head.rotation.y = Math.sin(t * 0.72 + 1.3) * 0.32;
          actor.head.rotation.z = Math.cos(t * 0.95) * 0.1;
        }
      } else if (actor.kind === 'heron') {
        const watch = (0.5 + 0.5 * Math.sin(t * 0.65)) ** 2.4;
        if (actor.head) {
          actor.head.rotation.x = 0.06 - watch * 0.54;
          actor.head.rotation.y = Math.sin(t * 0.58 + 2.1) * 0.4 * (1 - watch * 0.55);
        }
      } else if (actor.kind === 'camel') {
        if (actor.head) {
          actor.head.rotation.x = Math.sin(t * 0.78) * 0.18;
          actor.head.rotation.y = Math.sin(t * 0.48 + 1.1) * 0.28;
        }
      } else if (actor.kind === 'sheep') {
        const graze = (0.5 + 0.5 * Math.sin(t * 0.68)) ** 2.6;
        if (actor.head) {
          actor.head.rotation.x = -0.52 * graze;
          actor.head.rotation.y = Math.sin(t * 0.96 + 0.9) * 0.26 * (1 - graze * 0.65);
        }
        const hop = Math.max(0, Math.sin(t * 1.45 - 0.8)) ** 8;
        actor.root.position.y = actor.baseY + hop * 0.16;
      } else {
        const waddle = Math.sin(t * 2.9);
        actor.root.rotation.z = waddle * 0.082;
        actor.root.position.y = actor.baseY + Math.abs(waddle) * 0.028;
        const flap = 0.5 + 0.5 * Math.sin(t * 5.8 + 0.4);
        if (actor.wingL) actor.wingL.rotation.z = -0.12 - flap * 0.44;
        if (actor.wingR) actor.wingR.rotation.z = 0.12 + flap * 0.44;
      }
    }
  }

  update(
    s: number,
    riderPos: readonly [number, number, number],
    groundY: number,
    riderYaw: number,
    speed: number,
    eyePos: readonly [number, number, number],
    dt: number,
    time: number,
    still: boolean,
    inTunnel: boolean,
  ): BlendedClimate {
    const blend = this.graph.climateBlendAt(s);
    const climate = blendClimate(
      CLIMATE_PROFILES[blend.primarySlug],
      CLIMATE_PROFILES[blend.secondarySlug],
      blend.weight,
    );
    this.activeClimate = climate;

    // 1. Grounded contact shadow beneath bicycle
    const altitude = Math.max(0, riderPos[1] - groundY);
    this.contactShadow.position.set(riderPos[0], groundY + 0.04, riderPos[2]);
    this.contactShadow.rotation.y = riderYaw;
    const spreadScale = 1 + Math.min(1.4, altitude * 0.08);
    this.contactShadow.scale.setScalar(spreadScale);
    this.contactShadowMat.opacity = 0.44 * Math.exp(-altitude * 0.2);

    // 2. Sky dome, stars, aurora & ATMOSPHERE shader mood
    const animTime = still ? 0 : time;
    this.skyUniforms.uTop.value.setHex(climate.sky[0]);
    this.skyUniforms.uMid.value.setHex(climate.sky[1]);
    this.skyUniforms.uLow.value.setHex(climate.sky[2]);
    this.skyUniforms.uSun.value.setHex(climate.sun.color);
    this.skyUniforms.uSunSize.value = climate.sun.size * 0.72;
    this.skyUniforms.uAurora.value = climate.aurora;
    this.skyUniforms.uStars.value = climate.stars;
    this.skyUniforms.uTime.value = animTime;

    const sunHeightRad = (climate.sun.height * Math.PI) / 180;
    const sunTurnRad = (climate.sun.turn * Math.PI) / 180;
    this.skyUniforms.uSunDir.value
      .set(
        Math.sin(sunTurnRad) * Math.cos(sunHeightRad),
        Math.sin(sunHeightRad),
        -Math.cos(sunTurnRad) * Math.cos(sunHeightRad),
      )
      .normalize();

    this.mood.sunDir.copy(this.skyUniforms.uSunDir.value);
    this.mood.sunColor.setHex(climate.sun.color);
    (this.mood as { rays: number }).rays = inTunnel ? 0 : climate.rays;
    (this.mood as { vignette: number }).vignette = climate.vignette;
    (this.mood as { saturation: number }).saturation = climate.saturation;
    this.mood.shadeColor
      .setHex(climate.sky[0])
      .lerp(this.tmpColorA.setHex(climate.light.ground), 0.3);
    normalizeHue(this.mood.shadeColor);
    this.mood.lightColor.setHex(climate.light.sun);
    normalizeHue(this.mood.lightColor);

    this.skyMesh.position.set(eyePos[0], eyePos[1], eyePos[2]);
    this.stars.position.set(eyePos[0], eyePos[1], eyePos[2]);
    this.starUniforms.uOpacity.value = climate.stars;
    this.starUniforms.uTime.value = animTime;
    this.stars.visible = climate.stars > 0.01;
    if (!still) {
      this.stars.rotation.y = time * 0.004;
    }

    // 3. Smooth cave transition, atmospheric fog, cool/warm directional lighting & texel-snapped shadows
    const wantTunnel = inTunnel ? 1 : 0;
    const tunnelAlpha = dt > 0 ? 1 - Math.exp(-4.4 * Math.min(dt, 0.05)) : 1;
    this.tunnelBlend += (wantTunnel - this.tunnelBlend) * tunnelAlpha;
    const tb = this.tunnelBlend;

    this.fog.color.setHex(climate.sky[2]);
    if (tb > 0.01) {
      this.fog.color.lerp(this.caveGroundColor, tb * 0.72);
    }
    const openFogNear = climate.fog[0];
    const openFogFar = climate.fog[1];
    this.fog.near = openFogNear + (Math.min(openFogNear, 24) - openFogNear) * tb;
    this.fog.far = openFogFar + (Math.min(openFogFar, 138) - openFogFar) * tb;

    const skyFillScale = (0.3 + (1 - climate.stars) * 0.42) * (1 - tb * 0.78);
    this.birdSkyFillUniform.value
      .setHex(climate.sky[1])
      .lerp(this.tmpColorA.setHex(climate.light.sun), 0.34)
      .multiplyScalar(skyFillScale);

    this.sunLight.color.setHex(climate.light.sun);
    this.sunLight.intensity = climate.light.sunPower * (1 - tb * 0.86);
    this.hemiLight.color.setHex(climate.light.sky).lerp(this.caveSkyColor, tb * 0.7);
    this.hemiLight.groundColor.setHex(climate.light.ground).lerp(this.caveGroundColor, tb * 0.75);
    this.hemiLight.intensity = climate.light.power * (1 - tb * 0.32);

    // Smooth texel-grid snapping prevents shadow shimmer while keeping crisp contact on hills & trees
    const shadowLift = Math.max(sunHeightRad, 0.62);
    const texelWorld = (SHADOW_REACH * 2) / this.shadowRes;
    const snapStep = Math.max(texelWorld * 4, 0.5);
    const snapX = Math.round(riderPos[0] / snapStep) * snapStep;
    const snapY = Math.round(riderPos[1] / snapStep) * snapStep;
    const snapZ = Math.round(riderPos[2] / snapStep) * snapStep;
    this.sunLight.position.set(
      snapX + Math.sin(sunTurnRad) * Math.cos(shadowLift) * 140,
      snapY + Math.sin(shadowLift) * 140,
      snapZ - Math.cos(sunTurnRad) * Math.cos(shadowLift) * 140,
    );
    this.sunLight.target.position.set(snapX, snapY, snapZ);

    // 4. Water shallow-to-deep clarity & cave crystal/warm-lantern glow
    this.waterTimeUniform.value = animTime;
    if (this.waterMaterials.length > 0) {
      this.waterSkyColor.setHex(climate.sky[0]).lerp(this.tmpColorA.setHex(climate.sky[2]), 0.45);
      for (const mat of this.waterMaterials) {
        // Keep liquid water crisp & glossy with ZERO self-luminous jelly emissive!
        mat.color.copy(this.waterBaseColor).lerp(this.waterSkyColor, 0.12);
        mat.emissiveIntensity = 0.0;
        mat.roughness = 0.055;
      }
    }
    this.crystalTimeUniform.value = animTime;
    if (this.crystalMaterials.length > 0) {
      for (let i = 0; i < this.crystalMaterials.length; i += 1) {
        const mat = this.crystalMaterials[i];
        if (!mat) continue;
        mat.emissiveIntensity = 1.06 + 0.16 * Math.sin(animTime * 1.4 + i * 1.3);
      }
    }

    // 5. Soft valley-floor sea-of-clouds (strictly kept deep below eye level to avoid milky white veil)
    const mistStrength =
      climate.mist * 0.55 * smooth((eyePos[1] - 34) / 26) +
      0.18 *
        smooth((eyePos[1] - this.mistCenter.y - 16) / 18) *
        (climate.slug === 'cloudbridge' ? 1 : 0.28);
    this.tmpColorA
      .setHex(climate.sky[2])
      .lerp(this.tmpColorB.setHex(0xffffff), 0.38)
      .multiplyScalar(0.92);
    const mistBaseY = Math.min(this.mistCenter.y, eyePos[1] - 24);
    for (let k = 0; k < this.mistMeshes.length; k += 1) {
      const mesh = this.mistMeshes[k];
      const layer = MIST_LAYERS[k];
      if (!mesh || !layer) continue;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      const layerY = mistBaseY + layer[0];
      mesh.position.set(this.mistCenter.x, layerY, this.mistCenter.z);
      mat.opacity = Math.min(
        0.34,
        mistStrength * layer[1] * smooth((eyePos[1] - layerY - 12) / 14),
      );
      mesh.visible = mat.opacity > 0.008;
      if (!mesh.visible) continue;
      mat.color.copy(this.tmpColorA);
      if (mat.map && !still) {
        const drift = (k % 2 ? -1 : 1) * (0.0045 + k * 0.0012);
        mat.map.offset.set(time * drift, time * 0.0028);
      }
    }

    // Slow high-altitude stratiform cloud band drift (Y = 258m & 316m, never obstructing roads)
    for (let k = 0; k < this.stratiformClouds.length; k += 1) {
      const bandMesh = this.stratiformClouds[k];
      if (!bandMesh) continue;
      const bandMat = bandMesh.material as THREE.MeshBasicMaterial;
      bandMesh.visible = tb < 0.85;
      if (!bandMesh.visible) continue;
      const baseOp = k === 0 ? 0.22 : 0.16;
      bandMat.opacity = baseOp * (1 - tb) * (0.45 + 0.55 * (1 - climate.stars));
      bandMat.color.setHex(climate.sky[1]).lerp(this.tmpColorB.setHex(0xffffff), 0.58);
      if (!still) {
        bandMesh.rotation.y = time * (k === 0 ? 0.0065 : -0.0042);
      }
    }

    // 6. Drifting air particles & clouds & living flocks
    const air = climate.air;
    this.airPoints.visible = air !== null && climate.airOpacity > 0.01;
    if (air && this.airPoints.visible) {
      this.airUniforms.uTime.value = still ? 0 : time;
      this.airUniforms.uEye.value.set(eyePos[0], eyePos[1], eyePos[2]);
      this.airUniforms.uMove.value.set(air.drift, -air.fall, air.drift * 0.35);
      this.airUniforms.uSway.value = air.sway;
      this.airUniforms.uSize.value = air.size;
      this.airUniforms.uAmount.value = air.amount;
      this.airUniforms.uColor.value.setHex(air.color);
      this.airUniforms.uOpacity.value = climate.airOpacity;
    }

    this.animateFlocks(animTime);
    this.animateFauna(animTime);

    // Animate ONLY the 3 curated slow architectural dynamic anchors + shipping channel vessels:
    // 1. Windmill rotor blades
    for (const rotor of this.windmillRotors) {
      rotor.pivot.rotation.z = animTime * 0.62 + rotor.phase;
    }
    // 2. Lighthouse rotating volumetric beams (active at sunset, dawn & night)
    const duskFactor = Math.max(
      climate.stars,
      Math.max(0, Math.min(1, (22 - climate.sun.height) / 16)),
    );
    const beamOpacity = duskFactor * 0.15 * (1 - tb);
    for (const beam of this.lighthouseBeams) {
      beam.pivot.visible = beamOpacity > 0.005;
      if (beam.pivot.visible) {
        beam.mat.opacity = beamOpacity;
        beam.pivot.rotation.y = animTime * 0.42 + beam.phase;
      }
    }
    // 3. Highland hot-air balloons gentle thermal bobbing
    if (!still && this.balloonBatches.length > 0) {
      for (const entry of this.balloonBatches) {
        for (let i = 0; i < entry.records.length; i += 1) {
          const rec = entry.records[i];
          if (!rec) continue;
          const bobY = Math.sin(animTime * 0.58 + i * 1.73) * 0.95 * rec.scale;
          this.dummy.position.set(rec.pos[0], rec.pos[1] + bobY, rec.pos[2]);
          this.dummy.rotation.set(0, rec.rotY + Math.sin(animTime * 0.24 + i) * 0.08, 0);
          this.dummy.scale.setScalar(rec.scale);
          this.dummy.updateMatrix();
          this.spinMatrix.multiplyMatrices(this.dummy.matrix, entry.localMatrix);
          entry.batch.setMatrixAt(i, this.spinMatrix);
        }
        entry.batch.instanceMatrix.needsUpdate = true;
      }
    }
    // 4. Outer shipping channel cruising sailboats
    for (const vessel of this.channelVessels) {
      const ang = vessel.phase + animTime * vessel.angularSpeed;
      const vx = vessel.centerX + Math.cos(ang) * vessel.radiusX;
      const vz = vessel.centerZ + Math.sin(ang) * vessel.radiusZ;
      const dx = -Math.sin(ang) * vessel.radiusX * Math.sign(vessel.angularSpeed);
      const dz = Math.cos(ang) * vessel.radiusZ * Math.sign(vessel.angularSpeed);
      vessel.group.position.set(vx, 0.06 + Math.sin(animTime * 1.3 + vessel.phase) * 0.16, vz);
      vessel.group.rotation.set(
        Math.sin(animTime * 1.1 + vessel.phase) * 0.025,
        Math.atan2(-dx, -dz),
        Math.cos(animTime * 1.4 + vessel.phase) * 0.04,
      );
    }

    for (const actor of this.livingProps) {
      const t = animTime + actor.phase;
      if (actor.kind === 'float') {
        // Sailboats, kites & floating lanterns: smooth bobbing & wind drift tilt
        actor.group.position.y = actor.baseY + Math.sin(t * 1.6) * 0.28;
        actor.group.rotation.z = Math.sin(t * 1.2) * 0.07;
        actor.group.rotation.y = actor.baseRotY + Math.sin(t * 0.5) * 0.12;
      } else {
        // Flags: gentle breeze sway
        actor.group.rotation.z = Math.sin(t * 2.6) * 0.05;
      }
    }

    // 7. Companion spring follower & Lap 2+ behind-rider collectible respawn
    this.lastSimTime = time;
    if (!still) {
      this.respawnCollectiblesFarBehind(riderPos, time);
    }
    this.updateCompanions(climate.companion, riderPos, riderYaw, speed, dt, time, still, inTunnel);

    // 8. Animate collectibles, power-ups, tumbling barricades & updraft spirals
    for (const item of this.fishItems) {
      const batch = this.fishBatches.get(item.batchKey);
      if (!batch) continue;
      if (item.collected) {
        if (item.pop < 1) {
          item.pop = Math.min(1, item.pop + dt * 4.5);
          const sPop = (1 - item.pop) * 1.45;
          this.dummy.position.set(item.pos.x, item.pos.y + item.pop * 1.6, item.pos.z);
          this.dummy.rotation.set(0, animTime * 8 + item.phase, 0);
          this.dummy.scale.setScalar(sPop);
        } else {
          this.dummy.scale.setScalar(0);
        }
      } else {
        const bob = Math.sin(animTime * 2.6 + item.phase) * 0.22;
        this.dummy.position.set(item.pos.x, item.pos.y + bob, item.pos.z);
        this.dummy.rotation.set(0, animTime * 1.8 + item.phase, 0);
        this.dummy.scale.setScalar(item.gold ? 1.05 : 0.85);
      }
      this.dummy.updateMatrix();
      batch.setMatrixAt(item.instanceIndex, this.dummy.matrix);
    }
    for (const batch of this.fishBatches.values()) {
      batch.instanceMatrix.needsUpdate = true;
    }

    for (const item of this.powerupItems) {
      const [poseX, poseZ] = POWERUP_POSE[item.kind];
      if (item.collected) {
        if (item.pop < 1) {
          item.pop = Math.min(1, item.pop + dt * 4.2);
          item.mesh.position.y = item.pos.y + item.pop * 1.8;
          item.mesh.scale.setScalar(item.baseScale * (1 - item.pop));
          item.mesh.rotation.set(poseX, animTime * 9, poseZ);
          if (item.pop >= 1) item.mesh.visible = false;
        }
      } else {
        item.mesh.position.y = item.pos.y + Math.sin(animTime * 2.8 + item.phase) * 0.25;
        item.mesh.rotation.set(poseX, animTime * 2.0 + item.phase, poseZ);
      }
    }

    for (const ring of this.ringItems) {
      if (ring.collected) {
        if (ring.pop < 1) {
          ring.pop = Math.min(1, ring.pop + dt * 4);
          ring.mesh.scale.setScalar(1 + ring.pop * 0.55);
          if (ring.pop >= 1) ring.mesh.visible = false;
        }
      } else {
        ring.mesh.rotation.set(
          ring.pitch * 0.4,
          ring.yaw,
          Math.sin(animTime * 2.2 + ring.phase) * 0.11,
        );
        ring.mesh.scale.setScalar(1 + Math.sin(animTime * 4.2 + ring.phase) * 0.045);
      }
    }

    for (const token of this.tokenItems) {
      if (token.collected) {
        if (token.pop < 1) {
          token.pop = Math.min(1, token.pop + dt * 3.5);
          token.mesh.position.y = token.pos.y + token.pop * 2.2;
          token.mesh.scale.setScalar(1.35 * (1 - token.pop));
          token.mesh.rotation.y = animTime * 7;
          if (token.pop >= 1) token.mesh.visible = false;
        }
      } else {
        token.mesh.position.y = token.pos.y + Math.sin(animTime * 2.2 + token.pos.x) * 0.28;
        token.mesh.rotation.set(0.12, animTime * 1.5, -0.14);
      }
    }

    const restYOffset = 0.14;
    const flatPitch = Math.PI * 0.485;
    for (const ob of this.obstacleItems) {
      if (!ob.hit || ob.settled) continue;
      ob.vel.y -= BLOCK_GRAVITY * dt;
      ob.group.position.addScaledVector(ob.vel, dt);

      // Tip forward until lying flat across the road (never fly away or disappear; rider passes freely)
      if (ob.topplePitch < flatPitch) {
        ob.topplePitch = Math.min(flatPitch, ob.topplePitch + ob.topplePitchVel * dt);
      }
      ob.yawSpin += ob.yawSpinVel * dt;

      const restY = ob.groundY + restYOffset;
      if (ob.group.position.y <= restY) {
        ob.group.position.y = restY;
        if (Math.abs(ob.vel.y) > 0.6) {
          ob.vel.y = Math.abs(ob.vel.y) * BLOCK_BOUNCE;
        } else {
          ob.vel.y = 0;
        }
        const drag = Math.exp(-dt * 5.2);
        ob.vel.x *= drag;
        ob.vel.z *= drag;
        ob.yawSpinVel *= Math.exp(-dt * 6.5);
        ob.topplePitchVel = Math.max(ob.topplePitchVel, 6.0);
      }

      ob.group.rotation.order = 'YXZ';
      ob.group.rotation.set(-ob.topplePitch, ob.homeYaw + ob.yawSpin, 0);

      const horizSq = ob.vel.x * ob.vel.x + ob.vel.z * ob.vel.z;
      if (
        ob.group.position.y <= restY + 0.01 &&
        Math.abs(ob.vel.y) < 0.05 &&
        horizSq < 0.04 &&
        ob.topplePitch >= flatPitch - 0.02
      ) {
        ob.group.position.y = restY;
        ob.vel.set(0, 0, 0);
        ob.topplePitch = flatPitch;
        ob.group.rotation.set(-flatPitch, ob.homeYaw + ob.yawSpin, 0);
        ob.settled = true;
      }
    }

    return climate;
  }

  dispose(): void {
    for (const companion of this.companions) {
      companion.dispose();
    }
    this.companions.length = 0;

    for (const geo of this.bvhGeometries) {
      disposeBoundsTree.call(geo);
    }
    this.bvhGeometries.length = 0;

    for (const root of this.terrainRoots) {
      disposeObjectSubtree(root);
      root.removeFromParent();
    }
    this.terrainRoots.length = 0;

    for (const actor of this.faunaActors) {
      actor.root.removeFromParent();
    }
    this.faunaActors.length = 0;
    this.crystalMaterials.length = 0;

    for (const batch of this.instancedBatches) {
      batch.removeFromParent();
    }
    this.instancedBatches.length = 0;
    this.windmillRotors.length = 0;
    this.lighthouseBeams.length = 0;
    this.balloonBatches.length = 0;
    this.channelVessels.length = 0;
    this.stratiformClouds.length = 0;

    for (const disposable of this.ownedDisposables) {
      disposable.dispose();
    }
    this.ownedDisposables.length = 0;

    this.group.removeFromParent();
    if (this.scene.fog === this.fog) {
      this.scene.fog = null;
    }
  }
}
