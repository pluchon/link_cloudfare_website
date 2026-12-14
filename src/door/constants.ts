import * as THREE from 'three';
import type { Orbit } from './orbits';

// 五条探测器轨道都在盘面里（共面），半长轴 13 到 37 Rs，都在吸积盘（外径 10）外面；
// 偏心率和近心点方向各不相同，俯视时是五个错开的椭圆
export const PROBE_ORBITS: Orbit[] = [
  { a: 13, e: 0.12, inc: 0, node: 0, peri: 40, m0: 0.5 },
  { a: 18, e: 0.08, inc: 0, node: 0, peri: 120, m0: 2.0 },
  { a: 24, e: 0.16, inc: 0, node: 0, peri: 200, m0: 3.6 },
  { a: 30, e: 0.1, inc: 0, node: 0, peri: 300, m0: 5.0 },
  { a: 37, e: 0.18, inc: 0, node: 0, peri: 60, m0: 1.2 },
];

// 五个探测器的信标灯颜色：项目琥珀、工具青、探究紫、日常绿、小萌粉
export const PROBE_BEACONS = [0xffc070, 0x8fd4ff, 0xc8a0ff, 0x9fe6b0, 0xffa6c9];

// 空间站：45 Rs 的圆轨道，和盘面只差 3°，所以甲板上看到的几乎是侧视的经典造型
export const STATION_ORBIT: Orbit = { a: 45, e: 0, inc: -3, node: 0, peri: 0, m0: -Math.PI / 2 };

// 甲板局部坐标里的人眼
export const EYE_LOCAL = new THREE.Vector3(0, 0.32, 0.95);

// 自由视角：绕人马座 A* 黑洞巡航
export const FREE_DISTANCE = 68;
export const FREE_PHI = 0.76;

export const DISK_N = new THREE.Vector3(0, 1, 0);
export const DISK_U = new THREE.Vector3(1, 0, 0);
export const DISK_V = new THREE.Vector3(0, 0, -1);

export const LEAVE_MS = 3800;
export const RETURN_MS = 5200;
export const DOCK_MS = 2400;
export const UNDOCK_MS = 2600;
export const MAP_ENTER_MS = 4200;
export const MAP_LEAVE_MS = 3800;
export const GALAXY_FLY_MS = 3800;
export const STUDY_FLY_MS = 2350;
export const STUDY_FLY_BH_MS = 2200;
export const STUDY_LEAVE_MAP_MS = 1600;
export const FOLD_MS = 650;
export const DIVE_MS = 4600;
export const IMAGE_LAYER = 1;

// 统一深空连续对数尺度：顶部 6 Rs (人马座 A*) -> 100 AU -> 1 ly -> 50 kly -> 10 Mly -> 1.4 Gly (斯隆长城)
export const BASE_MIN_DIST = 6;
export const MAP_OVERVIEW_POS = new THREE.Vector3(22, 114, 224);
export const MAP_MAX_DIST = 460;

// 人马座 A* (M ≈ 4.3×10^6 M☉) 史瓦西半径约 0.0849 AU
export const RS_IN_AU = 0.0849;
export const AU_IN_LY = 1 / 63241.077;
export const RS_IN_LY = RS_IN_AU * AU_IN_LY;
export const PHYS_MIN_LY = BASE_MIN_DIST * RS_IN_LY;
export const PHYS_MAX_LY = 1.4e9;
const LOG_PHYS_MIN = Math.log(PHYS_MIN_LY);
const LOG_PHYS_MAX = Math.log(PHYS_MAX_LY);

export const ORIGIN = new THREE.Vector3();

export const clamp01 = (t: number) => Math.min(Math.max(t, 0), 1);

export const smooth = (t: number) => t * t * (3 - 2 * t);

// 五次平滑阶跃：起步与刹停零加速度冲击，转场平移顺滑不晕
export const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

// 慢加速巡航曲线（Beta(3,4) 精确积分）：极缓磁吸起步 -> 中段加速跃迁 -> 悠长失重悬停刹停
export const asymmetricCruise = (t: number) =>
  t * t * t * (20 - 45 * t + 36 * t * t - 10 * t * t * t);

export const uToPhysLy = (u: number) =>
  Math.exp(THREE.MathUtils.lerp(LOG_PHYS_MIN, LOG_PHYS_MAX, clamp01(u)));

export const physLyToU = (ly: number) =>
  clamp01((Math.log(Math.max(ly, PHYS_MIN_LY)) - LOG_PHYS_MIN) / (LOG_PHYS_MAX - LOG_PHYS_MIN));

export const uToPhysRs = (u: number) => uToPhysLy(u) / RS_IN_LY;

export const physRsToU = (rs: number) => physLyToU(rs * RS_IN_LY);

export const U_FREE = physRsToU(FREE_DISTANCE);
export const U_MAP_REF = 0.94;
export const U_STARMAP_UI = 0.72;

export const SCALE_TICKS = [
  { label: '6 Rs', u: 0 },
  { label: '100 AU', u: physLyToU(100 * AU_IN_LY) },
  { label: '1 ly', u: physLyToU(1) },
  { label: '50 kly', u: physLyToU(50_000) },
  { label: '10 Mly', u: physLyToU(10_000_000) },
  { label: '1.4 Gly', u: 1 },
] as const;

export function uToCamDist(u: number): number {
  const t = clamp01(u);
  if (t <= U_FREE) {
    return BASE_MIN_DIST * (FREE_DISTANCE / BASE_MIN_DIST) ** (t / U_FREE);
  }
  return FREE_DISTANCE * (MAP_MAX_DIST / FREE_DISTANCE) ** ((t - U_FREE) / (1 - U_FREE));
}

export function camDistToU(d: number): number {
  if (d <= BASE_MIN_DIST) return 0;
  if (d >= MAP_MAX_DIST) return 1;
  if (d <= FREE_DISTANCE) {
    return U_FREE * (Math.log(d / BASE_MIN_DIST) / Math.log(FREE_DISTANCE / BASE_MIN_DIST));
  }
  return (
    U_FREE + (1 - U_FREE) * (Math.log(d / FREE_DISTANCE) / Math.log(MAP_MAX_DIST / FREE_DISTANCE))
  );
}

export interface ScaleRigState {
  u: number;
  physLy: number;
  physRs: number;
  camDist: number;
  // Stratum 0: 基地黑洞、吸积盘、空间站、探测器、行星带 -> 收缩为温和金星点核
  baseScale: number;
  holeAlpha: number;
  basePropsAlpha: number;
  baseCoreOpacity: number;
  // Stratum 1: 斯隆长城宇宙纤维网 & STAR_NODES
  starmapScale: number;
  mapOpacity: number;
  cosmosMix: number;
}

const MAP_REF_DIST = uToCamDist(U_MAP_REF);
const MAP_REF_LY = uToPhysLy(U_MAP_REF);

export function computeScaleRig(uRaw: number): ScaleRigState {
  const u = clamp01(uRaw);
  const physLy = uToPhysLy(u);
  const physRs = physLy / RS_IN_LY;
  const camDist = uToCamDist(u);

  // Stratum 0 (6 Rs -> 1 Mly): 黑洞、空间站与探测器平滑缩入利落、柔和的暖金星点核心
  const baseScale = u <= U_FREE ? 1 : camDist / physRs;
  const holeAlpha = 1 - smooth(clamp01((u - 0.18) / 0.24));
  const basePropsAlpha = 1 - smooth(clamp01((u - 0.1) / 0.08));
  const baseCoreOpacity =
    smooth(clamp01((u - 0.16) / 0.14)) * (1 - smooth(clamp01((u - 0.72) / 0.14)));

  // Stratum 1 (1 Mly -> 1.4 Gly): 斯隆长城纤维网围绕基地暖金星点平滑展开
  const outerCam = Math.max(camDist, FREE_DISTANCE);
  const mapRatio = MAP_REF_LY / physLy;
  const starmapScale = (outerCam / MAP_REF_DIST) * (mapRatio >= 1 ? mapRatio ** 0.36 : mapRatio);
  const mapOpacity = smooth(clamp01((u - 0.36) / 0.42));
  const cosmosMix = smooth(clamp01((u - 0.16) / 0.55));

  return {
    u,
    physLy,
    physRs,
    camDist,
    baseScale,
    holeAlpha,
    basePropsAlpha,
    baseCoreOpacity,
    starmapScale,
    mapOpacity,
    cosmosMix,
  };
}

export function formatScaleDistance(u: number): string {
  const ly = uToPhysLy(u);
  const rs = ly / RS_IN_LY;
  if (rs < 120) return `${rs.toFixed(1)} Rs`;
  const au = ly / AU_IN_LY;
  if (au < 10_000) return `${au.toFixed(au < 100 ? 1 : 0)} AU`;
  if (ly < 1_000) return `${ly.toFixed(ly < 10 ? 2 : 0)} ly`;
  if (ly < 1e6) return `${(ly / 1e3).toFixed(ly < 1e4 ? 1 : 0)} kly`;
  if (ly < 1e9) return `${(ly / 1e6).toFixed(ly < 1e7 ? 1 : 0)} Mly`;
  return `${(ly / 1e9).toFixed(2)} Gly`;
}

// 三次贝塞尔：飞行路线用，起点终点每帧可以重新算（空间站、探测器都在动）
export function bezier(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  t: number,
  out: THREE.Vector3,
) {
  const u = 1 - t;
  return out
    .copy(p0)
    .multiplyScalar(u * u * u)
    .addScaledVector(p1, 3 * u * u * t)
    .addScaledVector(p2, 3 * u * t * t)
    .addScaledVector(p3, t * t * t);
}
