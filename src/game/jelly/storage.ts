import { readLocal, STORAGE_KEYS, writeLocal } from '@shared/utils/storage';
import type { DealerSave } from './dealer';

export const MAX_RECORDS = 20;
export const RESUME_WINDOW = 15 * 60 * 1000;

export interface Rec {
  score: number;
  time: number;
  tile: number;
  at: string;
}

export interface Saved {
  w: number;
  score: number;
  time: number;
  tile: number;
  reached: boolean;
  well: [number, number, number][];
  tray: number[];
  dewPending?: boolean;
  trayRescueLeft?: number;
  dealer?: DealerSave;
  at?: number;
}

export interface Store {
  best: number;
  records: Rec[];
  muted: boolean;
  save: Saved | null;
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function dateOf(ms = Date.now()): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function loadStore(): Store {
  const empty: Store = { best: 0, records: [], muted: false, save: null };
  const raw = readLocal(STORAGE_KEYS.jelly2048);
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<Store>;
    return {
      best: typeof parsed.best === 'number' ? parsed.best : 0,
      records: Array.isArray(parsed.records) ? parsed.records : [],
      muted: Boolean(parsed.muted),
      save: parsed.save ?? null,
    };
  } catch {
    return empty;
  }
}

export function writeStore(store: Store): void {
  writeLocal(STORAGE_KEYS.jelly2048, JSON.stringify(store));
}

// 写回前先合并磁盘上的最新成绩，避免双开游戏标签页时旧内存冲掉另一页刚结算的记录
export function commitStore(store: Store): void {
  const disk = loadStore();
  store.records = disk.records;
  store.best = Math.max(store.best, disk.best);
  writeStore(store);
}

export function recordRound(
  store: Store,
  score: number,
  time: number,
  maxTile: number,
  at = Date.now(),
): void {
  const disk = loadStore();
  store.records = disk.records;
  if (score > 0) {
    store.records.push({ score, time: Math.floor(time), tile: maxTile, at: dateOf(at) });
    store.records.sort((a, b) => b.score - a.score);
    store.records = store.records.slice(0, MAX_RECORDS);
  }
  store.best = Math.max(store.best, disk.best, score);
  store.save = null;
  writeStore(store);
}
