import { U_FREE, U_STARMAP_UI } from './constants';

export type Mode =
  | 'deck'
  | 'leaving'
  | 'free'
  | 'returning'
  | 'docking'
  | 'docked'
  | 'undocking'
  | 'warping'
  | 'diving';

export function backDestination(mode: Mode, base: boolean, scale: number) {
  if (mode === 'free') {
    if (!base && scale < U_STARMAP_UI) return 'map';
    if (scale > U_FREE + 0.08) return 'base';
    return 'deck';
  }
  if (mode === 'leaving' || mode === 'docked' || mode === 'docking' || mode === 'undocking')
    return 'deck';
  return 'stay';
}
