/**
 * First-person 360° camera math, close-up hotspot presets, telescope eyepiece preset,
 * and angle/distance-aware smooth transitions for the Medieval Study Room.
 */
import * as THREE from 'three';
import type { HotspotId } from './types';

export const EYE_POS = new THREE.Vector3(0, 1.56, 2.35);
export const MIN_PITCH = THREE.MathUtils.degToRad(-88);
export const MAX_PITCH = THREE.MathUtils.degToRad(72);
export const MIN_FOV = 28;
export const MAX_FOV = 68;
export const DEFAULT_FOV = 58;
export const OVERVIEW_YAW = 0.0;
export const OVERVIEW_PITCH = -0.05;

export interface CameraPreset {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface CameraTransition {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startYaw: number;
  deltaYaw: number;
  startPitch: number;
  deltaPitch: number;
  startFov: number;
  deltaFov: number;
  startTime: number;
  duration: number;
}

/** Wrap angle in radians into [-PI, PI]. */
export function wrapAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Cubic ease-in-out in [0, 1]. */
export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
}

/**
 * Grab-and-drag 360° panorama mapping: dragging left (dx < 0) moves the scene leftward
 * (reversing FPS look), and dragging down (dy > 0) pulls the ceiling down into view.
 */
export function computeDragLook(
  yaw: number,
  pitch: number,
  dx: number,
  dy: number,
  fov: number,
): { yaw: number; pitch: number } {
  const sens = 0.0032 * (fov / DEFAULT_FOV);
  return {
    yaw: wrapAngleRad(yaw + dx * sens),
    pitch: THREE.MathUtils.clamp(pitch + dy * sens, MIN_PITCH, MAX_PITCH),
  };
}

/** Compute yaw and pitch from a given camera position toward a 3D target point. */
export function computeYawPitchFromTo(
  from: THREE.Vector3,
  target: THREE.Vector3,
): { yaw: number; pitch: number } {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dz = target.z - from.z;
  const horiz = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dx, -dz);
  const pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(horiz, 1e-4)), MIN_PITCH, MAX_PITCH);
  return { yaw, pitch };
}

/**
 * Angle- and distance-aware smooth transition duration (ms) so returning from a far
 * close-up or opposite wall glides gracefully (600ms ~ 1050ms) instead of snapping.
 */
export function computeTransitionDuration(
  deltaYaw: number,
  deltaPitch: number,
  posDistance: number,
  reducedMotion: boolean,
): number {
  if (reducedMotion) return 140;
  const ang = Math.hypot(deltaYaw, deltaPitch);
  const ms = 580 + ang * 165 + posDistance * 120;
  return Math.round(THREE.MathUtils.clamp(ms, 600, 1050));
}

export const DESK_BOOK_PRESET: CameraPreset = {
  pos: [-1.26, 1.56, -1.78],
  target: [-1.26, 0.79, -2.74],
  fov: 38,
};

/** Eyepiece camera positioned at the dormer window line looking straight out through Mesh_SkylightGlass into unobstructed open sky. */
export const SCOPE_EYEPIECE_PRESET: CameraPreset = {
  pos: [2.66, 4.44, 1.65],
  target: [2.875, 4.44, 1.65],
  fov: 38,
};

export const HOTSPOT_PRESETS: Record<
  HotspotId,
  { label: string; href?: string; preset: CameraPreset }
> = {
  'shelf-project': {
    label: '项目',
    href: '/project/',
    preset: { pos: [-1.45, 2.24, -1.69], target: [-3.12, 2.18, -1.69], fov: 40 },
  },
  'shelf-tool': {
    label: '工具',
    href: '/tool/',
    preset: { pos: [-1.45, 2.24, -0.41], target: [-3.12, 2.18, -0.41], fov: 40 },
  },
  'shelf-explore': {
    label: '探究',
    href: '/explore/',
    preset: { pos: [-1.45, 1.42, -1.69], target: [-3.12, 1.36, -1.69], fov: 40 },
  },
  'shelf-daily': {
    label: '日常',
    href: '/daily/',
    preset: { pos: [-1.45, 1.42, -0.41], target: [-3.12, 1.36, -0.41], fov: 40 },
  },
  'shelf-xiaomeng': {
    label: '诺萌',
    href: '/xiaomeng/',
    preset: { pos: [-1.35, 0.88, -1.05], target: [-3.12, 0.52, -1.05], fov: 42 },
  },
  'tv-game': {
    label: '游戏大厅',
    href: '/game/',
    preset: { pos: [-1.42, 1.06, 2.28], target: [-3.06, 0.84, 2.12], fov: 38 },
  },
  'calendar-notice': {
    label: '公告栏',
    href: '/notice/',
    preset: { pos: [-1.75, 1.98, 0.635], target: [-3.35, 1.88, 0.635], fov: 42 },
  },
  'gallery-wall': {
    label: '画廊',
    href: '/gallery/',
    preset: { pos: [2.15, 2.04, -1.35], target: [2.15, 1.98, -3.37], fov: 42 },
  },
  'board-tags': {
    label: '标签',
    href: '/tags/',
    preset: { pos: [0.28, 2.02, -1.55], target: [0.28, 1.98, -3.37], fov: 40 },
  },
  'desk-about': {
    label: '关于我',
    href: '/about/',
    preset: { pos: [-1.88, 1.24, -1.78], target: [-2.02, 1.02, -3.08], fov: 38 },
  },
  'scope-door': {
    label: '望远镜 · 观测天窗',
    href: '/door/',
    preset: SCOPE_EYEPIECE_PRESET,
  },
  'clock-time': {
    label: '调整昼夜时间',
    preset: { pos: [-1.18, 1.12, -2.18], target: [-1.32, 0.88, -3.12], fov: 36 },
  },
  'lamp-toggle': {
    label: '书桌台灯',
    preset: { pos: [-2.05, 1.3, -1.95], target: [-2.5, 1.08, -2.78], fov: 38 },
  },
};

/** Fit both the occupied spines and the category plate above the navigation. */
export function fitShelf(
  preset: CameraPreset,
  bounds: { left: number; right: number; floor: number },
  aspect: number,
): CameraPreset {
  const left = Math.min(bounds.left, preset.target[2] - 0.16);
  const right = Math.max(bounds.right, preset.target[2] + 0.16);
  const z = (left + right) / 2;
  const y = bounds.floor + 0.19;
  const halfWidth = (right - left) / 2 + 0.055;
  const halfHeight = Math.max(0.54, halfWidth / Math.max(0.2, aspect));
  const distance = Math.max(1.5, halfHeight / Math.tan(THREE.MathUtils.degToRad(MAX_FOV / 2)));
  const fov = Math.max(preset.fov, THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight / distance)));
  return { pos: [-2.97 + distance, y + 0.06, z], target: [-2.97, y, z], fov };
}
