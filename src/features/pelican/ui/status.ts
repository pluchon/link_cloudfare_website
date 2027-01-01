import { type PelicanRiderPhysics, RIDER_EFFECT_SECONDS } from '../rider/rider-physics';
import { EFFECT_ICONS } from './hud';

const SPEED_FULL = 34;
interface TimerSlot {
  readonly row: HTMLElement;
  readonly icon: SVGElement;
  readonly name: HTMLElement;
  readonly bar: HTMLElement;
  readonly num: HTMLElement;
}

export function createRideStatus(root: HTMLElement, reducedMotion: boolean) {
  const boostBoxEl = root.querySelector<HTMLElement>('[data-boost-box]');
  const boostLabelEl = root.querySelector<HTMLElement>('[data-boost-label]');
  const boostBarEl = root.querySelector<HTMLElement>('[data-boost]');
  const boostNumEl = root.querySelector<HTMLElement>('[data-boost-num]');
  const flameBoxEl = root.querySelector<HTMLElement>('[data-flames]');
  const speedBarEl = root.querySelector<HTMLElement>('[data-speed]');
  const speedNumEl = root.querySelector<HTMLElement>('[data-speed-num]');
  const timersBoxEl = root.querySelector<HTMLElement>('[data-timers]');
  const flames = flameBoxEl ? Array.from(flameBoxEl.querySelectorAll<HTMLElement>('u')) : [];

  const timerSlots: TimerSlot[] = [];
  if (timersBoxEl) {
    for (const row of Array.from(timersBoxEl.querySelectorAll<HTMLElement>('[data-timer]'))) {
      const icon = row.querySelector<SVGElement>('[data-timer-icon]');
      const name = row.querySelector<HTMLElement>('[data-timer-name]');
      const bar = row.querySelector<HTMLElement>('[data-timer-bar]');
      const num = row.querySelector<HTMLElement>('[data-timer-num]');
      if (icon && name && bar && num) {
        timerSlots.push({ row, icon, name, bar, num });
      }
    }
  }

  const effects = [
    {
      key: 'blast' as const,
      name: '火箭',
      color: '#3fc8f0',
      icon: EFFECT_ICONS.rocket,
      left: 0,
      total: RIDER_EFFECT_SECONDS.blast,
    },
    {
      key: 'fever' as const,
      name: '辣椒',
      color: '#f6c12e',
      icon: EFFECT_ICONS.chili,
      left: 0,
      total: RIDER_EFFECT_SECONDS.fever,
    },
    {
      key: 'magnet' as const,
      name: '磁铁',
      color: '#e5604a',
      icon: EFFECT_ICONS.magnet,
      left: 0,
      total: RIDER_EFFECT_SECONDS.magnet,
    },
    {
      key: 'surge' as const,
      name: '加速',
      color: '#8f6fe0',
      icon: EFFECT_ICONS.surge,
      left: 0,
      total: RIDER_EFFECT_SECONDS.surge,
    },
  ];
  const activeEffects: typeof effects = [];
  return (physics: PelicanRiderPhysics | null, simTime: number, hideTimers: boolean): void => {
    if (!physics) return;

    const boostShare =
      physics.blast > 0
        ? Math.min(1, physics.blast / RIDER_EFFECT_SECONDS.blast)
        : physics.boostEnergy;

    if (boostBarEl) {
      boostBarEl.style.transform = `scaleX(${boostShare.toFixed(3)})`;
    }
    if (boostNumEl) {
      const note = String(Math.round(physics.boostEnergy * 100));
      if (boostNumEl.textContent !== note) boostNumEl.textContent = note;
    }
    if (speedBarEl) {
      speedBarEl.style.transform = `scaleX(${Math.min(1, physics.v / SPEED_FULL).toFixed(3)})`;
    }
    if (speedNumEl) {
      const kmh = String(Math.round(physics.v * 3.6));
      if (speedNumEl.textContent !== kmh) speedNumEl.textContent = kmh;
    }

    if (boostBoxEl) {
      boostBoxEl.toggleAttribute('data-active', physics.rushing);
      const burn =
        physics.blast > 0
          ? '6'
          : physics.surge > 0
            ? '5'
            : physics.overdrive
              ? '4'
              : physics.turbo
                ? '2'
                : physics.fever > 0
                  ? '3'
                  : physics.dashing
                    ? '1'
                    : '';
      if ((boostBoxEl.dataset.burn ?? '') !== burn) {
        if (burn) boostBoxEl.dataset.burn = burn;
        else delete boostBoxEl.dataset.burn;
      }
      const level = physics.boostEnergy < 0.25 ? 'low' : physics.boostEnergy < 0.6 ? 'mid' : 'high';
      if (boostBoxEl.dataset.level !== level) {
        boostBoxEl.dataset.level = level;
      }
      if (boostLabelEl) {
        const label =
          burn === '6'
            ? '火箭'
            : burn === '5'
              ? '助推'
              : burn === '4'
                ? '极速'
                : burn === '2'
                  ? '猛冲'
                  : burn === '3'
                    ? '辣椒'
                    : burn === '1'
                      ? '冲刺'
                      : '正常';
        if (boostLabelEl.textContent !== label) {
          boostLabelEl.textContent = label;
        }
      }

      if (burn && flameBoxEl && flames.length > 0) {
        flameBoxEl.style.width = `${(boostShare * 100).toFixed(1)}%`;
        const tall =
          burn === '6'
            ? 1.28
            : burn === '5'
              ? 1.2
              : burn === '4'
                ? 1.12
                : burn === '1'
                  ? 0.55
                  : 0.96;
        for (let i = 0; i < flames.length; i += 1) {
          const flame = flames[i];
          if (!flame) continue;
          const lead = 0.4 + 0.6 * (i / Math.max(1, flames.length - 1));
          const flick = reducedMotion
            ? 0.8
            : 0.62 +
              0.24 * Math.sin(simTime * 23 + i * 2.4) +
              0.14 * Math.sin(simTime * 37 + i * 5.1);
          flame.style.transform = `scaleY(${(tall * lead * flick).toFixed(3)})`;
        }
      }
    }

    // Bottom-right collapsible 4-tick power-up timers (ITEMS)
    if (!timersBoxEl) return;
    activeEffects.length = 0;
    if (!hideTimers) {
      for (const effect of effects) {
        effect.left = physics[effect.key];
        if (effect.left > 0) activeEffects.push(effect);
      }
      activeEffects.sort((a, b) => a.left - b.left);
      activeEffects.length = Math.min(3, activeEffects.length);
    }
    const anyLive = activeEffects.length > 0;
    if (timersBoxEl.hasAttribute('data-on') !== anyLive) {
      timersBoxEl.toggleAttribute('data-on', anyLive);
    }

    for (let k = 0; k < timerSlots.length; k += 1) {
      const slot = timerSlots[k];
      if (!slot) continue;
      const effect = activeEffects[k];
      const on = Boolean(effect);
      if (slot.row.hasAttribute('data-on') !== on) {
        slot.row.toggleAttribute('data-on', on);
      }
      if (!effect) continue;

      if (slot.row.dataset.key !== effect.key) {
        slot.row.dataset.key = effect.key;
        slot.icon.innerHTML = effect.icon;
        slot.name.textContent = effect.name;
        slot.row.style.setProperty('--meter', effect.color);
      }
      const share = Math.min(1, effect.left / effect.total);
      slot.bar.style.transform = `scaleX(${share.toFixed(3)})`;
      const secText = effect.left.toFixed(1);
      if (slot.num.textContent !== secText) {
        slot.num.textContent = secText;
      }
      const level = share < 0.25 ? 'low' : share < 0.5 ? 'mid' : '';
      if ((slot.row.dataset.left ?? '') !== level) {
        if (level) slot.row.dataset.left = level;
        else delete slot.row.dataset.left;
      }
    }
  };
}
