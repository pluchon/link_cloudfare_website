import * as THREE from 'three';
// 斯隆长城星图节点：hub 为可飞入中心黑洞并跃迁的核心星系
export interface StarNodeSpec {
  id: string;
  kind: 'hub' | 'landmark';
  name: string;
  code: string;
  sub: string;
  scaleLabel: string;
  position: [number, number, number];
  color: string;
  href?: string;
  targetLabel?: string;
  holeTheme?: number;
  holeScale?: number;
  diskTilt?: [number, number];
}

// 五个可交互核心星系节点（中心基地 + 四个高度错落的外围星系枢纽，画面简洁聚焦）
export const STAR_NODES: StarNodeSpec[] = [
  {
    id: 'base',
    kind: 'hub',
    name: '基地',
    code: 'OBSERVATION DECK · SGR A*',
    sub: 'BASE',
    scaleLabel: '原点',
    position: [0, 0, 0],
    color: '#ffc878',
    href: '/',
    targetLabel: '基地',
    holeTheme: 0,
    holeScale: 1,
    diskTilt: [0, 0],
  },
  {
    id: 'tags',
    kind: 'hub',
    name: '标签',
    code: 'SDSS-J1237 · 翡翠棱镜核',
    sub: 'TAGS',
    scaleLabel: '环状星系奇点',
    position: [46, 58, -76],
    color: '#6ee7b7',
    href: '/tags/',
    targetLabel: '标签星图',
    holeTheme: 3,
    holeScale: 1.92,
    diskTilt: [0.18, 0.22],
  },
  {
    id: 'gallery',
    kind: 'hub',
    name: '画廊',
    code: 'NGC-2026G · 玫瑰星云核心',
    sub: 'GALLERY',
    scaleLabel: '旋涡星系奇点',
    position: [-68, 40, -40],
    color: '#ff9ec7',
    href: '/gallery/',
    targetLabel: '诺诺的画廊',
    holeTheme: 1,
    holeScale: 1.85,
    diskTilt: [0.24, -0.15],
  },
  {
    id: 'about',
    kind: 'hub',
    name: '关于',
    code: 'NGC-2402 · 暮色星烬档案核',
    sub: 'ABOUT',
    scaleLabel: '透镜星系奇点',
    position: [-60, -26, 22],
    color: '#ff9d76',
    href: '/about/',
    targetLabel: '关于本站',
    holeTheme: 4,
    holeScale: 1.88,
    diskTilt: [-0.22, -0.14],
  },
  {
    id: 'game',
    kind: 'hub',
    name: '游戏',
    code: 'M-4321A · 电离棒旋核心',
    sub: 'ARCADE',
    scaleLabel: '棒旋星系奇点',
    position: [64, -50, 30],
    color: '#7ce2ff',
    href: '/game/',
    targetLabel: '游戏大厅',
    holeTheme: 2,
    holeScale: 1.85,
    diskTilt: [-0.2, 0.16],
  },
];

export const DOOR_STAR_NODES: StarNodeSpec[] = STAR_NODES;

// 极坐标外环方位角刻度（每 30° 一组，错落紧贴 90° 主尖针 r=224 与 30° 次尖针 r=212 外端）
export const AZIMUTH_LABELS = Array.from({ length: 12 }, (_, i) => {
  const deg = i * 30;
  const rad = (deg * Math.PI) / 180;
  const r = deg % 90 === 0 ? 234 : 221;
  return {
    deg: `${deg}°`,
    position: new THREE.Vector3(Math.cos(rad) * r, 0, Math.sin(rad) * r),
  };
});
