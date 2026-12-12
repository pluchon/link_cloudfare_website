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
export const MAP_ENTER_MS = 1350;
export const MAP_LEAVE_MS = 1200;
export const GALAXY_FLY_MS = 3800;
export const STUDY_FLY_MS = 2350;
export const STUDY_FLY_BH_MS = 2200;
export const STUDY_LEAVE_MAP_MS = 1600;
export const FOLD_MS = 650;
export const DIVE_MS = 4600;
export const IMAGE_LAYER = 1;

// 斯隆长城高空俯瞰默认机位与共用对数尺度参数（顶部 6 Rs -> 分界 35% -> 底部 1.4 GLY）
export const BASE_MIN_DIST = 6;
export const BASE_MAX_DIST = 240;
export const SCALE_SPLIT = 0.35;
export const MAP_OVERVIEW_POS = new THREE.Vector3(22, 114, 224);
export const MAP_MIN_DIST = 42;
export const MAP_MAX_DIST = 460;

export const ORIGIN = new THREE.Vector3();

export const clamp01 = (t: number) => Math.min(Math.max(t, 0), 1);

export const smooth = (t: number) => t * t * (3 - 2 * t);

// 五次平滑阶跃：起步与刹停零加速度冲击，转场平移顺滑不晕
export const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

// 慢加速巡航曲线（Beta(3,4) 精确积分）：极缓磁吸起步 -> 中段加速跃迁 -> 悠长失重悬停刹停
export const asymmetricCruise = (t: number) =>
  t * t * t * (20 - 45 * t + 36 * t * t - 10 * t * t * t);

export const baseDistToU = (d: number) =>
  SCALE_SPLIT *
  clamp01(
    (Math.log(Math.max(d, BASE_MIN_DIST)) - Math.log(BASE_MIN_DIST)) /
      (Math.log(BASE_MAX_DIST) - Math.log(BASE_MIN_DIST)),
  );

export const uToBaseDist = (u: number) =>
  Math.exp(
    THREE.MathUtils.lerp(
      Math.log(BASE_MIN_DIST),
      Math.log(BASE_MAX_DIST),
      clamp01(u / SCALE_SPLIT),
    ),
  );

export const mapDistToU = (d: number) =>
  SCALE_SPLIT +
  (1 - SCALE_SPLIT) *
    clamp01(
      (Math.log(Math.max(d, MAP_MIN_DIST)) - Math.log(MAP_MIN_DIST)) /
        (Math.log(MAP_MAX_DIST) - Math.log(MAP_MIN_DIST)),
    );

export const uToMapDist = (u: number) =>
  Math.exp(
    THREE.MathUtils.lerp(
      Math.log(MAP_MIN_DIST),
      Math.log(MAP_MAX_DIST),
      clamp01((u - SCALE_SPLIT) / (1 - SCALE_SPLIT)),
    ),
  );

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
