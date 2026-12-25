import { readLocal, STORAGE_KEYS, writeLocal } from '@shared/utils/storage';
import { CHARACTERS, type CharacterKind } from '../rider/characters';
export interface SavedRecord {
  score: number;
  fish: number;
  rings: number;
  tokens: number;
}

export function loadRecord(): SavedRecord {
  try {
    const raw = readLocal(STORAGE_KEYS.pelicanRide);
    if (!raw) return { score: 0, fish: 0, rings: 0, tokens: 0 };
    const parsed = JSON.parse(raw) as Partial<SavedRecord>;
    return {
      score: typeof parsed.score === 'number' && Number.isFinite(parsed.score) ? parsed.score : 0,
      fish: typeof parsed.fish === 'number' && Number.isFinite(parsed.fish) ? parsed.fish : 0,
      rings: typeof parsed.rings === 'number' && Number.isFinite(parsed.rings) ? parsed.rings : 0,
      tokens:
        typeof parsed.tokens === 'number' && Number.isFinite(parsed.tokens) ? parsed.tokens : 0,
    };
  } catch {
    return { score: 0, fish: 0, rings: 0, tokens: 0 };
  }
}

export function saveRecord(record: SavedRecord): void {
  writeLocal(STORAGE_KEYS.pelicanRide, JSON.stringify(record));
}
export function loadCharacter(): CharacterKind {
  const raw = readLocal(STORAGE_KEYS.pelicanRider);
  return CHARACTERS.find((c) => c.kind === raw)?.kind ?? 'white';
}
export function saveCharacter(kind: CharacterKind): void {
  writeLocal(STORAGE_KEYS.pelicanRider, kind);
}
