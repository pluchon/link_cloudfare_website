import { STORAGE_KEYS, writeLocal } from '@shared/utils/storage';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { isNightHour, normalizeHour, shortestHourDelta } from './lighting';
import { type OriginRect, TimeDial } from './TimeDial';

function getLocalHour(): number {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}

function syncDocumentTheme(hour: number): void {
  const next = isNightHour(hour) ? 'dark' : 'light';
  if (document.documentElement.dataset.theme !== next) {
    document.documentElement.dataset.theme = next;
    writeLocal(STORAGE_KEYS.theme, next);
  }
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
}

export default function TimeDialHost() {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [hour, setHour] = useState<number>(getLocalHour);
  const [originRect, setOriginRect] = useState<OriginRect | null>(null);
  const animRafRef = useRef<number>(0);

  const applyHour = useCallback((nextRaw: number) => {
    const next = normalizeHour(nextRaw);
    setHour(next);
    syncDocumentTheme(next);
    window.dispatchEvent(new CustomEvent('nn:hour-change', { detail: { hour: next } }));
  }, []);

  const stopAnim = useCallback(() => {
    if (animRafRef.current) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = 0;
    }
    setConfirming(false);
  }, []);

  const handleConfirm = useCallback(
    (targetRaw: number, rawDelta?: number) => {
      const target = normalizeHour(targetRaw);
      stopAnim();

      const startHour = hour;
      const rawDeltaHours =
        typeof rawDelta === 'number' && Math.abs(rawDelta) > 0.001
          ? rawDelta
          : shortestHourDelta(startHour, target);
      if (Math.abs(rawDeltaHours) < 0.001) {
        applyHour(target);
        setOpen(false);
        return;
      }
      // Cap multi-day visual sweep to at most 2 full 24h turns while landing strictly on target hour (date unchanged)
      const sign = rawDeltaHours >= 0 ? 1 : -1;
      const extraTurns = Math.min(2, Math.floor(Math.abs(rawDeltaHours) / 24));
      const rem = ((target - startHour) * sign + 24) % 24;
      const delta = sign * (extraTurns * 24 + rem);

      setConfirming(true);
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const duration = reduced
        ? 160
        : Math.round(Math.max(1350, Math.min(2600, 1150 + Math.abs(delta) * 55)));
      const startTime = performance.now();

      const step = (now: number) => {
        const p = Math.min(1, (now - startTime) / duration);
        const eased = easeInOutCubic(p);
        applyHour(normalizeHour(startHour + delta * eased));
        if (p < 1) {
          animRafRef.current = requestAnimationFrame(step);
        } else {
          animRafRef.current = 0;
          applyHour(target);
          window.setTimeout(
            () => {
              setConfirming(false);
              setOpen(false);
            },
            reduced ? 40 : 260,
          );
        }
      };

      animRafRef.current = requestAnimationFrame(step);
    },
    [applyHour, hour, stopAnim],
  );

  useEffect(() => {
    const initial = getLocalHour();
    setHour(initial);
    syncDocumentTheme(initial);
    window.dispatchEvent(new CustomEvent('nn:hour-change', { detail: { hour: initial } }));

    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ rect?: OriginRect }>).detail;
      const rect =
        detail?.rect ??
        document.querySelector<HTMLElement>('[data-room-clock]')?.getBoundingClientRect() ??
        null;
      setOriginRect(
        rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
      );
      setOpen(true);
    };

    const onSetHour = (e: Event) => {
      const detail = (e as CustomEvent<{ hour?: number }>).detail;
      if (typeof detail?.hour === 'number') {
        stopAnim();
        applyHour(detail.hour);
      }
    };

    window.addEventListener('nn:time-dial-open', onOpen);
    window.addEventListener('nn:hour-set', onSetHour);
    return () => {
      stopAnim();
      window.removeEventListener('nn:time-dial-open', onOpen);
      window.removeEventListener('nn:hour-set', onSetHour);
    };
  }, [applyHour, stopAnim]);

  return (
    <TimeDial
      open={open}
      confirming={confirming}
      hour={hour}
      originRect={originRect}
      onConfirm={handleConfirm}
      onClose={() => {
        if (!confirming) setOpen(false);
      }}
    />
  );
}
