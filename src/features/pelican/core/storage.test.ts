import { afterEach, expect, it, vi } from 'vitest';
import { loadCharacter, loadRecord, saveCharacter, saveRecord } from './storage';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('keeps existing rider selection and record keys', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) });
  const record = { score: 33, fish: 2, rings: 1, tokens: 0 };
  saveCharacter('penguin');
  saveRecord(record);
  expect(data.get('nn-pelican-rider')).toBe('penguin');
  expect(data.get('nn-pelican-ride')).toBe(JSON.stringify(record));
  expect(loadCharacter()).toBe('penguin');
  expect(loadRecord()).toEqual(record);
});

it('ignores corrupt or unavailable browser storage', () => {
  const empty = { score: 0, fish: 0, rings: 0, tokens: 0 };
  vi.stubGlobal('localStorage', { getItem: () => '{' });
  expect(loadRecord()).toEqual(empty);
  expect(loadCharacter()).toBe('white');
  vi.stubGlobal('localStorage', undefined);
  saveCharacter('bear');
  saveRecord(empty);
  expect(loadRecord()).toEqual(empty);
  expect(loadCharacter()).toBe('white');
});
