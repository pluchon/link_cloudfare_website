import * as THREE from 'three';
import { Companion } from '../../game/pelican/companion';
import { paveTexture } from '../../game/pelican/pave';
import {
  buildBird,
  buildBolt,
  buildChili,
  buildFish,
  buildGate,
  buildMagnet,
  buildObstacle,
  buildPad,
  buildProp,
  buildRing,
  buildRocket,
  buildSpring,
  buildToken,
  type FlockKind,
  type GateTheme,
} from '../../game/pelican/props';
import type { FishForm, PropKind, TokenKind } from '../../game/pelican/scenes';
import { createPelicanGltfLoader, type PropInstancesData, pelicanAssetUrl } from './assets';
import {
  type BlendedClimate,
  blendClimate,
  CLIMATE_PROFILES,
  type CompanionKind,
  type PaveKind,
} from './climate-profiles';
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

interface FishItem {
  readonly basePos: THREE.Vector3;
  readonly pos: THREE.Vector3;
  readonly phase: number;
  readonly gold: boolean;
  readonly batchKey: string;
  readonly instanceIndex: number;
  magnetized: boolean;
  collected: boolean;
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
  pop: number;
}

interface RingItem {
  readonly pos: THREE.Vector3;
  readonly yaw: number;
  readonly pitch: number;
  readonly phase: number;
  readonly mesh: THREE.Mesh;
  collected: boolean;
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

interface CloudDrifter {
  readonly mesh: THREE.Mesh;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly speed: number;
  readonly phase: number;
}

type FaunaKind = 'deer' | 'flamingo' | 'heron' | 'penguin' | 'polar_bear' | 'camel' | 'sheep';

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

const ZONE_GATES: Readonly<Record<ZoneSlug, Exclude<GateTheme, 'finish'>>> = {
  beach: 'driftwood',
  flower: 'flowers',
  sakura: 'sakura',
  balloon: 'balloons',
  pine: 'log',
  creek: 'bamboo',
  autumn: 'harvest',
  desert: 'adobe',
  palm: 'tiki',
  lighthouse: 'harbor',
  neon: 'neon',
  cave: 'crystal',
  aurora: 'ice',
  dawn: 'prayer',
  cloudbridge: 'pailou',
  canyon: 'stone',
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

type StaticPropKind = Exclude<PropKind, FlockKind>;

interface ZoneLandmarkSpec {
  readonly kind: StaticPropKind;
  readonly count: number;
  readonly side?: -1 | 1;
  readonly offset: number;
  readonly scale: number;
  readonly faceRoad?: boolean;
  readonly span?: boolean;
  readonly seaLevel?: boolean;
  readonly liftY?: number;
}

// Harmonized lightweight ambient accents only (clashing boxy legacy animals & buildings removed;
// sculpted multi-part animals will join via Blender in Step 3).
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
  balloon: [
    { kind: 'bunting', count: 3, offset: 0, scale: 1.0, span: true },
    { kind: 'kite', count: 4, offset: 14, scale: 1.3, liftY: 16 },
  ],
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

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = `
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uLow;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uSunSize;
uniform float uAurora;
uniform float uStars;
uniform float uTime;
varying vec3 vDir;

float skyHash(float n) { return fract(sin(n) * 43758.5453123); }
float skyHash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float skyNoise(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(skyHash(i), skyHash(i + 1.0), f * f * (3.0 - 2.0 * f));
}
float skyNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(skyHash2(i), skyHash2(i + vec2(1.0, 0.0)), u.x),
    mix(skyHash2(i + vec2(0.0, 1.0)), skyHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float skyFbm(float x) {
  return skyNoise(x) * 0.5 + skyNoise(x * 2.1 + 3.1) * 0.3 + skyNoise(x * 4.3 + 7.7) * 0.2;
}
float cloudFbm4(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * skyNoise2(p);
    p = rot * p * 2.04 + vec2(1.7, 3.1);
    a *= 0.49;
  }
  return v;
}
float cumulusDensity(vec2 p, float t) {
  vec2 drift = p + vec2(t * 0.011, t * 0.0045);
  float warp = cloudFbm4(drift * 0.58 + vec2(3.1, -2.4));
  float base = cloudFbm4(drift * 0.92 + vec2(warp * 0.72, -warp * 0.48));
  float detail = skyNoise2(drift * 3.1 - vec2(t * 0.018, 0.0));
  return smoothstep(0.46, 0.79, base * 0.86 + detail * 0.14);
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  float hPos = max(h, 0.0);

  // Smooth Rayleigh zenith-to-horizon airmass gradient
  float midMix = smoothstep(0.0, 0.34, hPos);
  float topMix = smoothstep(0.18, 0.88, pow(hPos, 0.78));
  vec3 color = mix(uLow, uMid, midMix);
  color = mix(color, uTop, topMix);

  // Mie forward scattering & luminous horizon aerial mist band
  float cosTheta = clamp(dot(dir, uSunDir), -1.0, 1.0);
  float dayFactor = 1.0 - uStars * 0.82;
  float lowSunBoost = 1.0 - smoothstep(0.08, 0.62, max(uSunDir.y, 0.0));
  float horizonBand = exp(-hPos * 8.5);
  float sunAzimuth = pow(max(cosTheta, 0.0), 2.5);

  // Warm sunward horizon scatter vs cool anti-solar mist
  vec3 horizonGlow = mix(uLow, uSun, 0.35 + 0.30 * lowSunBoost);
  color = mix(color, horizonGlow, horizonBand * (0.28 + 0.32 * sunAzimuth) * dayFactor);

  // Dual-lobe Mie solar corona (broad atmospheric veil + tight forward aureole)
  float mieBroad = pow(max(cosTheta, 0.0), 4.5) * (0.12 + 0.20 * lowSunBoost) * dayFactor;
  float mieTight = pow(max(cosTheta, 0.0), 26.0) * (0.20 + 0.16 * lowSunBoost) * (1.0 - uStars * 0.5);
  color += uSun * (mieBroad + mieTight) * smoothstep(-0.08, 0.12, h);

  // Layered high-altitude atmospheric clouds (volumetric-feel cumulus deck + delicate cirrus wisps)
  if (hPos > 0.025) {
    float horizonFade = smoothstep(0.03, 0.24, hPos) * (1.0 - smoothstep(0.86, 0.995, hPos));
    float nightDim = 0.20 + 0.80 * dayFactor;

    // Upper-troposphere silky cirrus streaks
    vec2 cirrusUv = (dir.xz / (hPos + 0.26)) * 0.62 + vec2(uTime * 0.0042, uTime * 0.0016);
    float cWarp = cloudFbm4(cirrusUv * 0.72 + vec2(2.3, -1.7));
    float cField = cloudFbm4(cirrusUv * vec2(1.45, 0.62) + vec2(cWarp * 0.78, -cWarp * 0.36));
    float cirrusMask = smoothstep(0.52, 0.84, cField) * smoothstep(0.04, 0.22, hPos) * (1.0 - smoothstep(0.72, 0.97, hPos));
    vec3 cirrusCol = mix(mix(uMid, vec3(1.0), 0.62), uSun * 1.08, 0.22 + 0.52 * pow(max(cosTheta, 0.0), 3.0)) * nightDim;
    color = mix(color, cirrusCol, cirrusMask * (0.28 + 0.12 * lowSunBoost) * nightDim);

    // Mid-high altitude sunlit cumulus deck with directional sun-march self-shadowing
    vec2 cumUv = (dir.xz / (hPos + 0.17)) * 0.46;
    float d0 = cumulusDensity(cumUv, uTime);
    if (d0 > 0.005) {
      vec2 sunProj = normalize(uSunDir.xz + vec2(0.0001)) * 0.16;
      float dSun = cumulusDensity(cumUv + sunProj, uTime);
      float lightTrans = clamp(1.0 - max(dSun - d0 * 0.35, 0.0) * 1.15, 0.15, 1.0);
      float silverLining = pow(max(cosTheta, 0.0), 5.0) * (1.0 - d0 * 0.55) * dayFactor;

      vec3 cloudShadow = mix(uMid * 0.78 + uLow * 0.22, uTop * 0.68 + uMid * 0.32, 0.36) * (0.42 + 0.58 * dayFactor);
      vec3 cloudLit = mix(vec3(0.99, 0.985, 0.97), uSun * 1.04, 0.24 + 0.48 * lowSunBoost) * nightDim;
      vec3 cumCol = mix(cloudShadow, cloudLit, smoothstep(0.18, 0.94, lightTrans));
      cumCol += uSun * silverLining * (0.34 + 0.28 * lowSunBoost);

      // Distance aerial perspective blends distant cloud bases softly into the horizon
      float aerial = smoothstep(0.03, 0.32, hPos);
      cumCol = mix(uLow, cumCol, 0.35 + 0.65 * aerial);
      float cumAlpha = d0 * horizonFade * (0.52 + 0.22 * dayFactor);
      color = mix(color, cumCol, clamp(cumAlpha, 0.0, 0.76));
    }
  }

  // Soft-edged solar / lunar disc + smooth inner halo
  float angle = acos(cosTheta);
  float aboveHorizon = smoothstep(-0.04, 0.02, h);
  float disc = (1.0 - smoothstep(uSunSize * 0.90, uSunSize * 1.04, angle)) * aboveHorizon;
  float halo = exp(-angle * angle / max(0.0001, uSunSize * uSunSize * 11.0)) * 0.26 * aboveHorizon;
  color = mix(color, uSun * 1.18, disc) + uSun * halo * (1.0 - disc);

  // Shimmering layered aurora curtains at night
  if (uAurora > 0.001 && h > 0.0) {
    float az = atan(dir.x, -dir.z);
    vec3 glow = vec3(0.0);
    float t = uTime;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float x = az * (2.2 + fk * 0.7);
      float fold = (skyFbm(x + t * 0.08 + fk * 13.0) - 0.5) * 0.17
        + (skyNoise(az * 9.0 - t * 0.35 + fk * 5.0) - 0.5) * 0.03;
      float base = 0.12 + fk * 0.095 + fold;
      float above = h - base;
      float r1 = skyNoise(az * 60.0 + t * 0.9 + fk * 11.0);
      float r2 = skyNoise(az * 23.0 - t * 0.4 + fk * 3.0);
      float rays = 0.55 + 0.30 * r1 + 0.25 * r2;
      float reach = 0.11 + 0.18 * r2 + 0.06 * fk;
      float curtain = smoothstep(-0.015, 0.02, above) * exp(-max(above, 0.0) / reach * 2.1);
      float fringe = smoothstep(-0.04, 0.0, above) * (1.0 - smoothstep(0.0, 0.015, above));
      float surge = 0.38 + 0.62 * smoothstep(0.25, 0.85, skyFbm(az * 1.3 - t * 0.12 + fk * 7.0));
      float pulse = 0.85 + 0.15 * sin(t * 0.6 + fk * 2.0 + az * 3.0);
      vec3 tint = mix(vec3(0.42, 1.0, 0.78), vec3(0.14, 0.90, 0.56), smoothstep(0.0, 0.045, above));
      tint = mix(tint, vec3(0.52, 0.28, 0.90), smoothstep(0.09, 0.34, above));
      glow += (tint * curtain * rays + vec3(0.92, 0.34, 0.64) * fringe * 0.38)
        * surge * pulse * (0.58 - fk * 0.14);
    }
    // Subtle polar horizon emerald reflection
    glow += vec3(0.08, 0.24, 0.22) * exp(-hPos * 7.0) * 0.45;
    color += glow * uAurora;
  }

  // Seamless horizon-to-fog blend below eye level so distant ridges & ocean never show a sharp edge
  float belowFog = 1.0 - smoothstep(-0.04, 0.035, h);
  color = mix(color, uLow, belowFog * 0.92);

  gl_FragColor = vec4(color, 1.0);
}`;

const STAR_VERTEX = `
attribute float aPhase;
attribute float aSize;
uniform float uTime;
uniform float uOpacity;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  float twinkle = 0.68 + 0.32 * sin(uTime * (1.4 + fract(aPhase * 3.7) * 1.8) + aPhase * 6.28318);
  vAlpha = uOpacity * twinkle;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * (0.85 + 0.22 * twinkle);
}`;

const STAR_FRAGMENT = `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  float core = smoothstep(0.5, 0.08, r);
  float alpha = core * core * vAlpha;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(vColor, alpha);
}`;

const CLOUD_VERTEX = `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}`;

const CLOUD_FRAGMENT = `
uniform vec3 uCloudTop;
uniform vec3 uCloudUnder;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorldPos;

float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float cNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(cHash(i), cHash(i + vec2(1.0, 0.0)), u.x),
    mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float cFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * cNoise(p);
    p = m * p * 2.02 + vec2(2.1, -1.7);
    a *= 0.49;
  }
  return v;
}

void main() {
  // Radial soft envelope guarantees zero rectangular plane borders
  vec2 centered = (vUv - 0.5) * 2.0;
  float radial = 1.0 - smoothstep(0.28, 0.98, length(centered));
  if (radial <= 0.002) discard;

  vec2 p = vWorldPos.xz * 0.0052 + vec2(uTime * 0.006, uTime * 0.0024);
  float warp = cFbm(p * 0.72 + vec2(4.2, -3.1));
  float n = cFbm(p * 1.18 + vec2(warp * 0.65, -warp * 0.42));
  float puff = smoothstep(0.38, 0.78, n) * radial;
  if (puff <= 0.008) discard;

  vec2 sunStep = normalize(uSunDir.xz + vec2(0.0001)) * 0.24;
  float nSun = cFbm((p + sunStep) * 1.18 + vec2(warp * 0.65, -warp * 0.42));
  float lit = clamp(0.68 + (n - nSun) * 1.8, 0.0, 1.0);
  vec3 col = mix(uCloudUnder, uCloudTop, smoothstep(0.15, 0.92, lit));
  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float rim = pow(max(dot(viewDir, uSunDir), 0.0), 4.0) * (1.0 - puff * 0.45);
  col += uSunColor * rim * 0.24;

  float dist = length(vWorldPos - cameraPosition);
  float fogFactor = smoothstep(uFogNear * 1.35, uFogFar * 1.85, dist);
  col = mix(col, uFogColor, fogFactor * 0.65);
  float alpha = puff * uOpacity * 0.58 * (1.0 - fogFactor * 0.48);
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const AIR_VERTEX = `
attribute float aSeed;
uniform float uTime;
uniform vec3 uEye;
uniform vec3 uMove;
uniform vec3 uBox;
uniform float uSway;
uniform float uSize;
uniform float uAmount;
varying float vFade;

void main() {
  vec3 p = position + uMove * uTime;
  p.x += sin(uTime * 1.5 + aSeed * 12.0) * uSway;
  p.z += cos(uTime * 1.3 + aSeed * 9.0) * uSway;
  vec3 rel = mod(p - uEye + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 edge = smoothstep(vec3(0.0), vec3(4.0), uBox * 0.5 - abs(rel));
  vFade = edge.x * edge.y * edge.z * step(aSeed, uAmount);
  vec4 mv = modelViewMatrix * vec4(uEye + rel, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((uSize * 320.0) / max(1.0, -mv.z), 1.5, 18.0);
}`;

const AIR_FRAGMENT = `
uniform vec3 uColor;
uniform float uOpacity;
varying float vFade;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float edge = 1.0 - r2 * 4.0;
  float alpha = exp(-r2 * 16.0) * edge * edge * vFade * uOpacity;
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(uColor, alpha);
}`;

const AIR_COUNT = 320;
const AIR_BOX: readonly [number, number, number] = [64, 24, 64];
const SHADOW_REACH = 76;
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

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
    const rng = seeded(20261113);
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
  const emissiveBoost = pave === 'neon' ? 0.56 : pave === 'crystal' ? 0.38 : 0;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: pave === 'neon' ? 0.36 : pave === 'ice' ? 0.42 : 0.88,
    metalness: pave === 'neon' ? 0.12 : 0.02,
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
    boundary?.prevPave === 'neon' ? 0.56 : boundary?.prevPave === 'crystal' ? 0.38 : 0;
  const nextGlow =
    boundary?.nextPave === 'neon' ? 0.56 : boundary?.nextPave === 'crystal' ? 0.38 : 0;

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
      'varying vec2 vRoadPaveUv;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n  vRoadPaveUv = uv;',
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
` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  vec4 roadPave = texture2D(uPaveTex, vRoadPaveUv);
  vec3 roadCurrCol = mix(uCurrBase, roadPave.rgb, roadPave.a);
  float roadEdgeNoise = (
    sin(vRoadPaveUv.x * 23.0 + sin(vRoadPaveUv.y * 5.7)) * 0.52 +
    sin(vRoadPaveUv.x * 47.0 - vRoadPaveUv.y * 8.3) * 0.48
  ) * 0.24;
  float roadWPrev = 1.0 - smoothstep(-1.0, 1.0, (vRoadPaveUv.y - uStartV) / uFadeV + roadEdgeNoise);
  float roadWNext = smoothstep(-1.0, 1.0, (vRoadPaveUv.y - uEndV) / uFadeV + roadEdgeNoise);
  vec3 roadFinalCol = roadCurrCol;
  float roadFinalGlow = roadPave.a * uPaveGlow;
  vec3 roadGlowTint = roadPave.rgb;
  if (roadWPrev > 0.002) {
    vec4 prevSample = texture2D(uPrevTex, vRoadPaveUv);
    vec3 prevCol = mix(uPrevBase, prevSample.rgb, prevSample.a);
    roadFinalCol = mix(roadFinalCol, prevCol, roadWPrev);
    roadFinalGlow = mix(roadFinalGlow, prevSample.a * uPrevGlow, roadWPrev);
    roadGlowTint = mix(roadGlowTint, prevSample.rgb, roadWPrev);
  }
  if (roadWNext > 0.002) {
    vec4 nextSample = texture2D(uNextTex, vRoadPaveUv);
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
  totalEmissiveRadiance += roadGlowTint * roadFinalGlow;`,
        );
  };
  const bKey = boundary ? `${boundary.prevPave}-${boundary.nextPave}` : 'none';
  material.customProgramCacheKey = () => `pelican-road-pave-blend-v2-${pave}-${bKey}`;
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
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly cloudUniforms: {
    uCloudTop: THREE.IUniform<THREE.Color>;
    uCloudUnder: THREE.IUniform<THREE.Color>;
    uSunColor: THREE.IUniform<THREE.Color>;
    uSunDir: THREE.IUniform<THREE.Vector3>;
    uFogColor: THREE.IUniform<THREE.Color>;
    uFogNear: THREE.IUniform<number>;
    uFogFar: THREE.IUniform<number>;
    uOpacity: THREE.IUniform<number>;
    uTime: THREE.IUniform<number>;
  };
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
  private readonly mistCenter = new THREE.Vector3();
  private readonly flocks: FlockGroup[] = [];
  private readonly clouds: CloudDrifter[] = [];
  private readonly faunaActors: FaunaActor[] = [];
  private readonly livingProps: Array<{
    readonly group: THREE.Group;
    readonly kind: 'float' | 'sway';
    readonly baseY: number;
    readonly baseRotY: number;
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
  private readonly terrainMeshes: THREE.Mesh[] = [];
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
  private readonly waterBaseColor = new THREE.Color(0x3ba9be);
  private readonly waterSkyColor = new THREE.Color();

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

    // 1. Lights & Fog
    this.fog = new THREE.Fog(0xfdf3de, 140, 620);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(0xd9f0ff, 0xe8d3a8, 1.5);
    this.group.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff2d6, 2.2);
    this.sunLight.castShadow = true;
    const shadowRes = isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    this.sunLight.shadow.camera.left = -SHADOW_REACH;
    this.sunLight.shadow.camera.right = SHADOW_REACH;
    this.sunLight.shadow.camera.top = SHADOW_REACH;
    this.sunLight.shadow.camera.bottom = -SHADOW_REACH;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.04;
    this.group.add(this.sunLight, this.sunLight.target);

    // Shared PointLight reused by cave wisp & lighthouse firefly companions (AGENTS.md rule)
    this.lamp = new THREE.PointLight(0x9fe8ff, 0, 14, 1.8);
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

    this.cloudUniforms = {
      uCloudTop: { value: new THREE.Color(0xfffcf5) },
      uCloudUnder: { value: new THREE.Color(0xd2e4f2) },
      uSunColor: { value: new THREE.Color(0xfff5d4) },
      uSunDir: { value: new THREE.Vector3(0, 0.4, -0.9).normalize() },
      uFogColor: { value: new THREE.Color(0xfef1d4) },
      uFogNear: { value: 155 },
      uFogFar: { value: 680 },
      uOpacity: { value: 0.94 },
      uTime: { value: 0 },
    };
    this.cloudMat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: CLOUD_VERTEX,
        fragmentShader: CLOUD_FRAGMENT,
        uniforms: this.cloudUniforms,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
    );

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
    const skyGeo = this.track(new THREE.SphereGeometry(1450, 32, 20));
    const skyMat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: this.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -2;
    this.group.add(this.skyMesh);

    // 3. Crisp twinkling spectral starfield dome
    const starRng = seeded(20261214);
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
    const airRng = seeded(918273);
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

  setShadows(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    this.sunLight.castShadow = enabled;
    for (const actor of this.faunaActors) {
      actor.root.removeFromParent();
    }
    this.faunaActors.length = 0;
    this.crystalMaterials.length = 0;

    for (const batch of this.instancedBatches) {
      batch.castShadow = enabled;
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
   * Load Blender-exported `island_terrain.glb`, `pelican_props.glb`, `pelican_items.glb`,
   * and `pelican_fauna.glb` + scatter `instances.json`.
   * Gracefully falls back to a clean procedural ribbon road if terrain GLB is unavailable.
   */
  async loadAssets(
    instances: PropInstancesData | null,
    onProgress?: (part: number) => void,
  ): Promise<void> {
    const bundle = createPelicanGltfLoader();
    try {
      let terrainLoaded = false;
      try {
        const terrainGltf = await bundle.loader.loadAsync(pelicanAssetUrl('island_terrain.glb'));
        this.installTerrain(terrainGltf.scene);
        terrainLoaded = true;
      } catch {
        // Fallback road/ocean ribbon ensures playable experience even before GLB export finishes
      }
      onProgress?.(0.58);

      if (!terrainLoaded) {
        this.buildFallbackTerrain();
      }

      // Ground all procedural gates & signature landmarks via downward raycast against Island_Terrain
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
        const zIdx = zones.findIndex((z) => z.slug === zoneSlug);
        const currZone = zones[zIdx];
        const prevZone = zIdx >= 0 ? zones[(zIdx - 1 + zones.length) % zones.length] : undefined;
        const nextZone = zIdx >= 0 ? zones[(zIdx + 1) % zones.length] : undefined;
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
              fadeV: 2.6,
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
      } else if (combined.includes('island_cave') || nameLower.includes('cave')) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        this.collisionMeshes.push(obj);
        this.enhanceCaveMaterial(obj);
      } else {
        obj.castShadow = true;
        obj.receiveShadow = true;
        this.harmonizeMatteMaterial(obj, 0.86);
        if (combined.includes('island_terrain') || nameLower.includes('terrain')) {
          this.enhanceTerrainMaterial(obj);
          this.collisionMeshes.push(obj);
          this.terrainMeshes.push(obj);
        }
      }
    });
  }

  private harmonizeMatteMaterial(mesh: THREE.Mesh, minRoughness: number): void {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.roughness = Math.max(mat.roughness, minRoughness);
        mat.metalness = Math.min(mat.metalness, 0.06);
      }
    }
  }

  /**
   * Enrich `Island_Terrain` with lightweight world-space procedural geological strata,
   * rock crag striations, and painterly meadow/sand/snow micro-texture so mountains never read as smooth plastic!
   */
  private enhanceTerrainMaterial(mesh: THREE.Mesh): void {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      mat.roughness = 0.89;
      mat.metalness = 0.02;
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader =
          'varying vec3 vTerrainWPos;\nvarying vec3 vTerrainWNorm;\n' +
          shader.vertexShader.replace(
            '#include <worldpos_vertex>',
            `#include <worldpos_vertex>
  vTerrainWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vTerrainWNorm = normalize(mat3(modelMatrix) * objectNormal);`,
          );
        shader.fragmentShader =
          `varying vec3 vTerrainWPos;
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
          shader.fragmentShader.replace(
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
  vec3 rockShade = mix(vec3(0.76, 0.74, 0.72), vec3(1.12, 1.09, 1.05), strataCrisp * 0.65 + cragNoise * 0.35);
  float microTint = 1.0 + groundDetail * (1.0 - cliffMask * 0.45);
  diffuseColor.rgb *= mix(vec3(microTint), rockShade * (0.94 + gFine * 0.14), cliffMask * 0.78);
  // Subtle crevice darkening on steep vertical fissures
  float fissure = smoothstep(0.68, 0.92, cragNoise) * cliffMask;
  diffuseColor.rgb *= (1.0 - fissure * 0.16);`,
          );
      };
      mat.customProgramCacheKey = () => 'pelican-terrain-strata-v1';
      mat.needsUpdate = true;
    }
  }

  private enhanceWaterMaterial(mesh: THREE.Mesh): void {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.roughness = Math.min(mat.roughness, 0.16);
        mat.metalness = Math.max(mat.metalness, 0.14);
        mat.transparent = true;
        mat.opacity = 0.96;
        mat.side = THREE.DoubleSide;
        this.waterBaseColor.copy(mat.color);
        this.waterMaterials.push(mat);
      }
    }
  }

  private enableVertexColorEmissive(mat: THREE.MeshStandardMaterial): void {
    mat.vertexColors = true;
    mat.emissive.setHex(0xffffff);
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

  private enableCrystalShader(mat: THREE.MeshStandardMaterial): void {
    // True translucent, faceted, jewel-like quartz shader:
    // dark rich crystalline interior + icy Fresnel rim refraction + twinkling facet specular!
    mat.vertexColors = true;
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

  private enableCaveRiverShader(mat: THREE.MeshStandardMaterial): void {
    // Luminous subterranean turquoise-cyan & amethyst-reflected crystal cavern river + cascading waterfalls
    mat.vertexColors = true;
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
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const matName = `${mesh.name} ${mat.name}`.toLowerCase();
      if (matName.includes('crystal') || matName.includes('amethyst') || matName.includes('vein')) {
        this.enableCrystalShader(mat);
        this.crystalMaterials.push(mat);
      } else if (matName.includes('river') || matName.includes('waterfall')) {
        this.enableCaveRiverShader(mat);
      } else if (matName.includes('lantern')) {
        this.enableVertexColorEmissive(mat);
        mat.emissiveIntensity = 1.68;
        mat.roughness = 0.24;
        mat.metalness = 0.04;
      } else if (matName.includes('wood')) {
        this.enableVertexColorEmissive(mat);
        mat.emissiveIntensity = 0.1;
        mat.roughness = 0.86;
        mat.metalness = 0.03;
      } else {
        this.enableVertexColorEmissive(mat);
        mat.flatShading = true;
        mat.emissiveIntensity = 0.24;
        mat.roughness = Math.max(mat.roughness, 0.86);
        mat.metalness = Math.min(mat.metalness, 0.06);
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
        const mats = Array.isArray(clonedMat) ? clonedMat : [clonedMat];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            if (m.emissive.getHex() === 0) {
              if (isNeonProp) {
                m.color.multiplyScalar(0.68);
                m.roughness = 0.42;
                m.metalness = 0.34;
              } else {
                m.roughness = Math.max(m.roughness, 0.86);
                m.metalness = Math.min(m.metalness, 0.04);
              }
            } else {
              if (isCrystalProp) {
                this.enableCrystalShader(m);
                this.crystalMaterials.push(m);
              } else {
                // Every Blender emissive prop (`Mat_Prop_Emit`: neon signs, warm amber streetlamps, cabin windows)
                // encodes its hue in vertex COLOR_0 — ALWAYS multiply emissive by vColor so lamps never clip to flat white!
                this.enableVertexColorEmissive(m);
                m.emissiveIntensity = isNeonProp ? 1.12 : 1.06;
              }
            }
          }
        }

        const batch = new THREE.InstancedMesh(clonedGeo, clonedMat, records.length);
        batch.castShadow = this.shadowsEnabled;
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
          { slug: 'pine', count: 6, offset: 9.6, minY: 0.4, scaleRange: [0.92, 1.15] },
          { slug: 'autumn', count: 6, offset: 9.8, minY: 0.4, scaleRange: [0.92, 1.15] },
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
          { slug: 'aurora', count: 7, offset: 8.8, minY: 0.25, scaleRange: [0.92, 1.16] },
          { slug: 'dawn', count: 5, offset: 9.2, minY: 0.25, scaleRange: [0.9, 1.12] },
        ],
      },
      {
        kind: 'polar_bear',
        rootKey: 'fauna_polar_bear',
        headKey: 'fauna_polar_bear_head',
        zones: [
          { slug: 'aurora', count: 5, offset: 11.4, minY: 0.3, scaleRange: [0.95, 1.18] },
          { slug: 'dawn', count: 4, offset: 11.2, minY: 0.3, scaleRange: [0.92, 1.14] },
        ],
      },
      {
        kind: 'camel',
        rootKey: 'fauna_camel',
        headKey: 'fauna_camel_head',
        zones: [{ slug: 'desert', count: 8, offset: 11.5, minY: 0.4, scaleRange: [0.94, 1.16] }],
      },
      {
        kind: 'sheep',
        rootKey: 'fauna_sheep',
        headKey: 'fauna_sheep_head',
        zones: [
          { slug: 'flower', count: 8, offset: 9.8, minY: 0.4, scaleRange: [0.9, 1.14] },
          { slug: 'balloon', count: 7, offset: 9.6, minY: 0.4, scaleRange: [0.9, 1.14] },
          { slug: 'creek', count: 5, side: 1, offset: 9.4, minY: 0.4, scaleRange: [0.88, 1.1] },
        ],
      },
    ];

    const rng = seeded(20261217);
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
        const zone = this.graph.getZoneBySlug(habitat.slug);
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
          const lateral =
            side * Math.max(frame.width * 0.5 + 4.2, habitat.offset + (rng() - 0.5) * 3.0);
          const px = frame.pos[0] + frame.right[0] * lateral;
          const pz = frame.pos[2] + frame.right[2] * lateral;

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
    const rng = seeded(20261215);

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

    const placeObstacle = (branchId: string, s: number, laneSide: -1 | 1): void => {
      const frame = this.graph.sample(branchId, s);
      if (frame.surface === 'launch' || frame.width < 8.0) return;
      const laneOffset = laneSide * Math.min(2.6, frame.width * 0.27);
      const pos = new THREE.Vector3(
        frame.pos[0] + frame.right[0] * laneOffset,
        frame.pos[1] + 0.03,
        frame.pos[2] + frame.right[2] * laneOffset,
      );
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

    const scatterFishAlong = (branchId: string, length: number, stepMeters: number): void => {
      for (let baseS = 24; baseS < length - 24; baseS += stepMeters) {
        const probe = this.graph.sample(branchId, baseS);
        if (probe.surface === 'launch') continue;

        const maxLane = Math.max(1.4, probe.width * 0.32);
        const lane = (Math.floor(rng() * 3) - 1) * maxLane;
        const arcCount = 4 + Math.floor(rng() * 3);
        const spec = ZONE_FISH[probe.zone];
        const isGoldArc = rng() < 0.14;

        for (let k = 0; k < arcCount; k += 1) {
          const s = baseS + k * 5.0;
          if (branchId !== 'main' && s >= length - 8) break;
          if (hasObstacleNear(branchId, s, 12)) continue;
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
          pop: 0,
        });
      }
    }

    // 2. All 16 unique zone tokens
    for (const zone of this.graph.getZones()) {
      const tokenDef = ZONE_TOKENS[zone.slug];
      const tokenS = zone.startS + (zone.endS - zone.startS) * 0.52;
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
      if (hasObstacleNear(branchId, s, 14)) return;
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
      if (hasObstacleNear(branchId, s, 14)) return;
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

    // 5a. Pre-place parabolic jump arcs over every bouncy spring pad
    for (const sp of placedSprings) {
      addJumpArcRings(sp.branchId, sp.s, sp.y, 13.5, 26, 3);
    }

    // 5b. Pre-place jump arcs & sky ribbons for authored spline glideFeatures (ramps & ring_arcs)
    for (const feat of this.graph.getGlideFeatures()) {
      if (feat.kind === 'ramp') {
        const launchVy = Math.max(9.5, Math.min(14.5, feat.lift * 1.05));
        const rampFrame = this.graph.sample(feat.branchId, feat.s);
        addJumpArcRings(feat.branchId, feat.s, rampFrame.pos[1], launchVy, 28, 3);
      } else if (feat.kind === 'ring_arc') {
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
    const rng = seeded(20261216);

    for (const mesh of this.terrainMeshes) {
      mesh.updateMatrixWorld(true);
    }

    // 1. All 16 unique zone entrance gates spanning each zone's `startS` (with buried leg plinths)
    const plinthGeo = this.track(new THREE.BoxGeometry(0.84, 1, 0.84));
    const plinthMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x6c655c, roughness: 0.86, metalness: 0.0 }),
    );
    for (const zone of this.graph.getZones()) {
      const frame = this.graph.sample('main', zone.startS + 2);
      const gateBuilt = buildGate(frame.width, ZONE_GATES[zone.slug]);
      this.track(gateBuilt.lit);
      const gateGroup = new THREE.Group();
      gateGroup.position.set(frame.pos[0], frame.pos[1], frame.pos[2]);
      gateGroup.rotation.y = frame.yaw;

      const litMesh = new THREE.Mesh(gateBuilt.lit, this.litMat);
      litMesh.castShadow = true;
      litMesh.receiveShadow = true;
      gateGroup.add(litMesh);

      if (gateBuilt.glow) {
        this.track(gateBuilt.glow);
        gateGroup.add(new THREE.Mesh(gateBuilt.glow, this.glowMat));
      }

      // Ground both gate posts against Island_Terrain so zero legs ever float on embankments
      const postHalf = frame.width * 0.5 + 1.6;
      for (const side of [-1, 1] as const) {
        const postX = frame.pos[0] + frame.right[0] * (side * postHalf);
        const postZ = frame.pos[2] + frame.right[2] * (side * postHalf);
        const hit = this.raycastTerrainDown(postX, postZ);
        const targetFloor = hit ? Math.min(frame.pos[1], hit.y) - 1.2 : frame.pos[1] - 1.6;
        const drop = frame.pos[1] + 0.15 - targetFloor;
        if (drop > 0.2) {
          const plinth = new THREE.Mesh(plinthGeo, plinthMat);
          plinth.position.set(side * postHalf, 0.15 - drop * 0.5, 0);
          plinth.scale.set(1, drop, 1);
          plinth.castShadow = true;
          plinth.receiveShadow = true;
          gateGroup.add(plinth);
        }
      }

      this.group.add(gateGroup);
    }

    // 2. Signature zone landmarks (props.ts), raycast-grounded against Island_Terrain & slope-filtered
    const hasTerrainRaycast = this.terrainMeshes.length > 0;
    const propShapeCache = new Map<StaticPropKind, ReturnType<typeof buildProp>>();
    const getPropShape = (kind: StaticPropKind) => {
      let cached = propShapeCache.get(kind);
      if (!cached) {
        cached = buildProp(kind);
        if (cached.lit) this.track(cached.lit);
        if (cached.glow) this.track(cached.glow);
        if (cached.flat) this.track(cached.flat);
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

          // Keep road-spanning bunting arches strictly clear of entire Y-branch spans
          // (fork flare, parallel corridor, and merge zone) so neither pole ever clips a road
          if (spec.span && this.graph.isInsideAnyBranchSpan(s, 42)) {
            continue;
          }

          const side: -1 | 1 = spec.side ?? (i % 2 === 0 ? -1 : 1);
          const lateral = spec.span
            ? 0
            : side * Math.max(frame.width * 0.5 + 3.4, spec.offset + (rng() - 0.5) * 2.2);
          const px = frame.pos[0] + frame.right[0] * lateral;
          const pz = frame.pos[2] + frame.right[2] * lateral;

          let py = frame.pos[1] + (spec.liftY ?? 0);
          let spanScaleX = spec.scale;
          if (spec.span) {
            // Guarantee poles clear actual road half-width + generous 2.6m grassy shoulder on BOTH sides
            const targetHalf = Math.max(7.6, frame.width * 0.5 + 2.6);
            const leftPoleX = px - frame.right[0] * targetHalf;
            const leftPoleZ = pz - frame.right[2] * targetHalf;
            const rightPoleX = px + frame.right[0] * targetHalf;
            const rightPoleZ = pz + frame.right[2] * targetHalf;
            if (
              this.graph.isPointNearAnyRoad(leftPoleX, py, leftPoleZ, 1.8, s) ||
              this.graph.isPointNearAnyRoad(rightPoleX, py, rightPoleZ, 1.8, s)
            ) {
              continue;
            }
            spanScaleX = targetHalf / 7.4;
            if (hasTerrainRaycast) {
              const hitL = this.raycastTerrainDown(leftPoleX, leftPoleZ);
              const hitR = this.raycastTerrainDown(rightPoleX, rightPoleZ);
              const lowestPoleY = Math.min(hitL?.y ?? py, hitR?.y ?? py, py);
              // Sink pole roots slightly below lowest side terrain so neither pole floats on sloped hills
              py = Math.min(py, lowestPoleY + 0.15);
            }
          } else if (spec.seaLevel) {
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
          if (spec.span) {
            group.rotation.y = frame.yaw;
            group.scale.set(spanScaleX, spec.scale, spec.scale);
          } else if (spec.faceRoad) {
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
            spec.kind === 'kiteBlue' ||
            spec.kind === 'lanternFloat'
          ) {
            this.livingProps.push({
              group,
              kind: 'float',
              baseY: py,
              baseRotY: group.rotation.y,
              phase: rng() * Math.PI * 2,
            });
          } else if (
            spec.kind === 'bunting' ||
            spec.kind === 'flagRed' ||
            spec.kind === 'flagBlue'
          ) {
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
      const zone = this.graph.getZoneBySlug(entry.zone);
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

    // 4. High-altitude translucent atmospheric cloud veil planes (zero blocky low-poly blobs!)
    const cloudPlaneGeo = this.track(new THREE.PlaneGeometry(1, 1));
    cloudPlaneGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 14; i += 1) {
      const mesh = new THREE.Mesh(cloudPlaneGeo, this.cloudMat);
      const angle = (i / 14) * Math.PI * 2 + rng() * 0.35;
      const dist = 140 + rng() * 560;
      const baseX = Math.cos(angle) * dist;
      const baseZ = Math.sin(angle) * dist;
      const baseY = 235 + rng() * 115;
      mesh.position.set(baseX, baseY, baseZ);
      const spanX = 160 + rng() * 150;
      const spanZ = 110 + rng() * 110;
      mesh.scale.set(spanX, 1, spanZ);
      mesh.rotation.y = rng() * Math.PI * 2;
      mesh.renderOrder = -1;
      this.group.add(mesh);
      this.clouds.push({
        mesh,
        baseX,
        baseY,
        baseZ,
        speed: 1.4 + rng() * 1.1,
        phase: rng() * Math.PI * 2,
      });
    }

    // 5. 4-layer Cloudbridge & Alpine snow-mist valley clouds spanning high mountain valleys
    const cbZone = this.graph.getZoneBySlug('cloudbridge');
    const cbMid = this.graph.sample('main', (cbZone.startS + cbZone.endS) * 0.5);
    this.mistCenter.set(cbMid.pos[0], Math.max(2, cbMid.pos[1] - 36), cbMid.pos[2]);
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
  }

  /** Reset collected collectibles (e.g., on new session or full lap refresh). */
  resetCollectibles(keepTokens = false): void {
    for (const ring of this.ringItems) {
      ring.collected = false;
      ring.pop = 0;
      ring.mesh.visible = true;
      ring.mesh.scale.setScalar(1);
    }
    for (const fish of this.fishItems) {
      fish.magnetized = false;
      fish.collected = false;
      fish.pop = 0;
      fish.pos.copy(fish.basePos);
    }
    for (const item of this.powerupItems) {
      item.collected = false;
      item.pop = 0;
      item.mesh.visible = true;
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
      ob.hit = false;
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
        const graze = (0.5 + 0.5 * Math.sin(t * 0.52)) ** 3;
        if (actor.head) {
          actor.head.rotation.x = -0.76 * graze;
          actor.head.rotation.y = Math.sin(t * 0.88 + 0.7) * 0.38 * (1 - graze * 0.7);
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
      } else if (actor.kind === 'polar_bear') {
        if (actor.head) {
          actor.head.rotation.y = Math.sin(t * 0.55 + 0.5) * 0.32;
          actor.head.rotation.x = -0.08 + Math.sin(t * 0.92) * 0.14;
        }
        actor.root.rotation.z = Math.sin(t * 0.72) * 0.025;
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

    // 3. Fog, lighting, sky-bird bounce & climate-tracked 3D clouds
    this.fog.color.setHex(climate.sky[2]);
    this.fog.near = inTunnel ? Math.min(climate.fog[0], 38) : climate.fog[0];
    this.fog.far = inTunnel ? Math.min(climate.fog[1], 240) : climate.fog[1];

    const skyFillScale = inTunnel ? 0.12 : 0.3 + (1 - climate.stars) * 0.42;
    this.birdSkyFillUniform.value
      .setHex(climate.sky[1])
      .lerp(this.tmpColorA.setHex(climate.light.sun), 0.34)
      .multiplyScalar(skyFillScale);

    const dayLight = 1 - climate.stars * 0.85;
    const lowSun = 1 - smooth((climate.sun.height - 6) / 30);
    this.cloudUniforms.uCloudTop.value
      .setHex(0xfffcf6)
      .lerp(this.tmpColorA.setHex(climate.sun.color), 0.24 + 0.46 * lowSun)
      .lerp(this.tmpColorB.setHex(climate.sky[1]), climate.stars * 0.68)
      .multiplyScalar(0.42 + 0.58 * dayLight);
    this.cloudUniforms.uCloudUnder.value
      .setHex(climate.sky[1])
      .lerp(this.tmpColorA.setHex(climate.sky[2]), 0.38)
      .lerp(this.tmpColorB.setHex(climate.light.ground), 0.16)
      .multiplyScalar(0.38 + 0.52 * dayLight);
    this.cloudUniforms.uSunColor.value
      .setHex(climate.sun.color)
      .multiplyScalar(0.32 + 0.78 * dayLight);
    this.cloudUniforms.uSunDir.value.copy(this.skyUniforms.uSunDir.value);
    this.cloudUniforms.uFogColor.value.setHex(climate.sky[2]);
    this.cloudUniforms.uFogNear.value = this.fog.near;
    this.cloudUniforms.uFogFar.value = this.fog.far;
    this.cloudUniforms.uOpacity.value = inTunnel ? 0 : 0.72 + 0.22 * dayLight;
    this.cloudUniforms.uTime.value = animTime;

    this.sunLight.color.setHex(climate.light.sun);
    this.sunLight.intensity = inTunnel ? climate.light.sunPower * 0.25 : climate.light.sunPower;
    this.hemiLight.color.setHex(climate.light.sky);
    this.hemiLight.groundColor.setHex(climate.light.ground);
    this.hemiLight.intensity = climate.light.power;

    const shadowLift = Math.max(sunHeightRad, 0.66);
    const snapX = Math.round(riderPos[0] / 8) * 8;
    const snapY = Math.round(riderPos[1] / 8) * 8;
    const snapZ = Math.round(riderPos[2] / 8) * 8;
    this.sunLight.position.set(
      snapX + Math.sin(sunTurnRad) * Math.cos(shadowLift) * 180,
      snapY + Math.sin(shadowLift) * 180,
      snapZ - Math.cos(sunTurnRad) * Math.cos(shadowLift) * 180,
    );
    this.sunLight.target.position.set(snapX, snapY, snapZ);

    // 4. Water sky reflection shimmer & cave crystal warmth pulse
    if (this.waterMaterials.length > 0) {
      this.waterSkyColor.setHex(climate.sky[0]).lerp(this.tmpColorA.setHex(climate.sky[2]), 0.56);
      const shimmer = 0.17 + Math.sin(animTime * 1.6) * 0.025;
      const sheen = 0.14 + (1 - climate.stars) * 0.12;
      for (const mat of this.waterMaterials) {
        mat.color.copy(this.waterBaseColor).lerp(this.waterSkyColor, 0.34);
        mat.emissive.copy(this.waterSkyColor);
        mat.emissiveIntensity = inTunnel ? 0.06 : sheen;
        mat.roughness = shimmer;
      }
    }
    this.crystalTimeUniform.value = animTime;
    if (this.crystalMaterials.length > 0) {
      for (let i = 0; i < this.crystalMaterials.length; i += 1) {
        const mat = this.crystalMaterials[i];
        if (!mat) continue;
        mat.emissiveIntensity = 1.02 + 0.14 * Math.sin(animTime * 1.4 + i * 1.3);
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
    for (const actor of this.livingProps) {
      const t = animTime + actor.phase;
      if (actor.kind === 'float') {
        // Sailboats, kites & floating lanterns: smooth bobbing & wind drift tilt
        actor.group.position.y = actor.baseY + Math.sin(t * 1.6) * 0.28;
        actor.group.rotation.z = Math.sin(t * 1.2) * 0.07;
        actor.group.rotation.y = actor.baseRotY + Math.sin(t * 0.5) * 0.12;
      } else {
        // Flags & bunting: gentle breeze sway
        actor.group.rotation.z = Math.sin(t * 2.6) * 0.05;
      }
    }
    for (const cloud of this.clouds) {
      cloud.mesh.position.x =
        cloud.baseX + Math.sin(animTime * 0.03 * cloud.speed + cloud.phase) * 32;
      cloud.mesh.position.z =
        cloud.baseZ + Math.cos(animTime * 0.024 * cloud.speed + cloud.phase) * 18;
    }

    // 7. Companion spring follower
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

    for (const disposable of this.ownedDisposables) {
      disposable.dispose();
    }
    this.ownedDisposables.length = 0;

    this.group.removeFromParent();
    this.scene.fog = null;
  }
}
