/**
 * Safe wrappers around localStorage / sessionStorage that degrade silently
 * in private browsing modes or restricted iframe environments.
 */
export const STORAGE_KEYS = {
  theme: 'nn-theme',
  sunset: 'nn-room-sunset',
  palette: 'nn-palette',
  entered: 'nn-entered',
  arrive: 'nn-arrive',
  studyReady: 'nn-study-ready',
  doorReady: 'nn-door-ready',
  jelly2048: 'nn-jelly-2048',
  pelicanRide: 'nn-pelican-ride',
  pelicanRider: 'nn-pelican-rider',
} as const;

export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export function removeSession(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore storage quota / private-mode errors
  }
}
