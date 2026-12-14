import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatHour, isNightHour, normalizeHour } from './lighting';

export interface OriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TimeDialProps {
  open: boolean;
  confirming?: boolean;
  hour: number;
  originRect?: OriginRect | null;
  onConfirm: (hour: number, deltaHours: number) => void;
  onClose: () => void;
}

const DIAL_CX = 150;
const DIAL_CY = 150;
const DIAL_R = 112;

/** Generate gear tooth path centered at (0, 0). */
function buildGearPath(teeth: number, rOuter: number, rInner: number, holeR: number): string {
  const parts: string[] = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.66;
    const a4 = a0 + step * 0.82;
    const p0 = `${(Math.cos(a0) * rInner).toFixed(2)} ${(Math.sin(a0) * rInner).toFixed(2)}`;
    const p1 = `${(Math.cos(a1) * rOuter).toFixed(2)} ${(Math.sin(a1) * rOuter).toFixed(2)}`;
    const p2 = `${(Math.cos(a2) * rOuter).toFixed(2)} ${(Math.sin(a2) * rOuter).toFixed(2)}`;
    const p3 = `${(Math.cos(a3) * rInner).toFixed(2)} ${(Math.sin(a3) * rInner).toFixed(2)}`;
    const p4 = `${(Math.cos(a4) * rInner).toFixed(2)} ${(Math.sin(a4) * rInner).toFixed(2)}`;
    parts.push(`${i === 0 ? 'M' : 'L'} ${p0} L ${p1} L ${p2} L ${p3} L ${p4}`);
  }
  parts.push('Z');
  if (holeR > 0) {
    parts.push(
      `M ${holeR.toFixed(2)} 0 A ${holeR.toFixed(2)} ${holeR.toFixed(2)} 0 1 0 ${(-holeR).toFixed(2)} 0 A ${holeR.toFixed(2)} ${holeR.toFixed(2)} 0 1 0 ${holeR.toFixed(2)} 0 Z`,
    );
  }
  return parts.join(' ');
}

/** Hour [0, 24) -> angle in degrees where 12:00 (noon) is top (-90 deg). */
function hourToDeg(hour: number): number {
  return ((normalizeHour(hour) - 12) / 24) * 360 - 90;
}

function pointerToHour(clientX: number, clientY: number, rect: DOMRect): number {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const rad = Math.atan2(clientY - cy, clientX - cx);
  const degFromTop = ((rad * 180) / Math.PI + 90 + 360) % 360;
  return normalizeHour(12 + (degFromTop / 360) * 24);
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const diff = (endDeg - startDeg + 360) % 360;
  const s = (startDeg * Math.PI) / 180;
  const e = ((startDeg + diff) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(s);
  const y1 = cy + r * Math.sin(s);
  const x2 = cx + r * Math.cos(e);
  const y2 = cy + r * Math.sin(e);
  const large = diff > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

// Constellations inside the astrolabe sky disc (rotated strictly with draftHour)
const CONSTELLATIONS: ReadonlyArray<{ pts: ReadonlyArray<[number, number]> }> = [
  {
    pts: [
      [84, 118],
      [98, 108],
      [114, 112],
      [126, 122],
      [142, 118],
      [146, 134],
      [128, 136],
    ],
  },
  {
    pts: [
      [164, 96],
      [176, 86],
      [188, 98],
      [202, 88],
      [212, 102],
    ],
  },
  {
    pts: [
      [130, 198],
      [148, 186],
      [168, 200],
      [150, 214],
    ],
  },
];

// Multi-size & multi-tint background stars inside the sky disc
const STAR_FIELD: ReadonlyArray<{
  x: number;
  y: number;
  r: number;
  fill: string;
  op: number;
  sparkle?: boolean;
}> = [
  { x: 102, y: 86, r: 1.4, fill: '#fff4d6', op: 0.85, sparkle: true },
  { x: 136, y: 82, r: 1.0, fill: '#cfe4ff', op: 0.72 },
  { x: 184, y: 128, r: 1.5, fill: '#fff4d6', op: 0.9, sparkle: true },
  { x: 214, y: 146, r: 1.1, fill: '#ffd6e7', op: 0.7 },
  { x: 196, y: 186, r: 1.4, fill: '#cfe4ff', op: 0.85 },
  { x: 104, y: 178, r: 1.2, fill: '#fff4d6', op: 0.75 },
  { x: 86, y: 152, r: 0.9, fill: '#ffffff', op: 0.65 },
  { x: 162, y: 162, r: 1.2, fill: '#cfe4ff', op: 0.8, sparkle: true },
  { x: 118, y: 148, r: 0.8, fill: '#ffffff', op: 0.55 },
  { x: 148, y: 98, r: 0.7, fill: '#ffd6e7', op: 0.55 },
  { x: 174, y: 146, r: 0.9, fill: '#fff4d6', op: 0.65 },
  { x: 122, y: 212, r: 1.0, fill: '#cfe4ff', op: 0.65 },
  { x: 182, y: 214, r: 0.85, fill: '#ffffff', op: 0.55 },
  { x: 92, y: 134, r: 0.75, fill: '#cfe4ff', op: 0.55 },
  { x: 206, y: 122, r: 0.8, fill: '#fff4d6', op: 0.6 },
  { x: 156, y: 74, r: 1.1, fill: '#fff4d6', op: 0.72 },
  { x: 142, y: 168, r: 0.7, fill: '#ffffff', op: 0.5 },
  { x: 194, y: 164, r: 1.25, fill: '#ffd6e7', op: 0.72, sparkle: true },
];

export function TimeDial({
  open,
  confirming = false,
  hour,
  originRect,
  onConfirm,
  onClose,
}: TimeDialProps) {
  const [rendered, setRendered] = useState(open);
  const [animOpen, setAnimOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [anchorHour, setAnchorHour] = useState(hour);
  const [deltaHours, setDeltaHours] = useState(0);
  const lastAngleRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (open) {
      setAnchorHour(hour);
      setDeltaHours(0);
      lastAngleRef.current = null;
      setRendered(true);
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setAnimOpen(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setAnimOpen(false);
    setDragging(false);
    lastAngleRef.current = null;
    const timer = window.setTimeout(() => setRendered(false), 230);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirming) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirming, onClose]);

  const gearMain = useMemo(() => buildGearPath(24, 34, 28, 10), []);
  const gearTopRight = useMemo(() => buildGearPath(16, 23, 18.5, 6), []);
  const gearBotRight = useMemo(() => buildGearPath(18, 26, 21, 7), []);

  const getPointerAngle = useCallback((clientX: number, clientY: number): number | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return Math.atan2(clientY - cy, clientX - cx);
  }, []);

  const beginDragAt = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      const a = getPointerAngle(clientX, clientY);
      if (!svg || a === null) return;
      lastAngleRef.current = a;
      const clickedHour = pointerToHour(clientX, clientY, svg.getBoundingClientRect());
      const diff = ((clickedHour - normalizeHour(anchorHour + deltaHours) + 36) % 24) - 12;
      if (Math.abs(diff) > 0.15) {
        setDeltaHours((prev) => prev + diff);
      }
    },
    [anchorHour, deltaHours, getPointerAngle],
  );

  const moveDragTo = useCallback(
    (clientX: number, clientY: number) => {
      const a = getPointerAngle(clientX, clientY);
      if (a === null) return;
      const prev = lastAngleRef.current;
      lastAngleRef.current = a;
      if (prev === null) return;
      const dAng = Math.atan2(Math.sin(a - prev), Math.cos(a - prev));
      setDeltaHours((cur) => cur + (dAng / (Math.PI * 2)) * 24);
    },
    [getPointerAngle],
  );

  if (!rendered) return null;

  const draftHour = normalizeHour(anchorHour + deltaHours);
  const dayOffset = Math.floor((anchorHour + deltaHours) / 24);
  const dayShiftLabel =
    dayOffset > 0 ? `+ ${dayOffset}日` : dayOffset < 0 ? `- ${Math.abs(dayOffset)}日` : '';

  // During drag: target pointer & gears preview `draftHour`, fixed pointer stays at `anchorHour`,
  // and card theme stays LOCKED to current `hour`.
  // During confirm sweep: `hour` sweeps smoothly to `draftHour`, transitioning both card & 3D room.
  const dialHour = confirming ? hour : draftHour;
  const night = isNightHour(hour);
  const fixedDeg = confirming ? hourToDeg(hour) : hourToDeg(anchorHour);
  const arcStartDeg = fixedDeg;
  const endDeg = hourToDeg(draftHour);
  const targetDeg = hourToDeg(draftHour);
  const targetRad = (targetDeg * Math.PI) / 180;
  const handleX = DIAL_CX + DIAL_R * Math.cos(targetRad);
  const handleY = DIAL_CY + DIAL_R * Math.sin(targetRad);

  // Coupled gear & constellation rotation driven strictly by dialHour
  const baseRot = ((dialHour - 12) / 24) * 360;
  const gearMainRot = -baseRot;
  const gearTopRot = baseRot * 1.5;
  const gearBotRot = -baseRot * 1.333;
  const skyRot = baseRot * 0.65;

  let originStyle = '50% 50%';
  if (originRect && typeof window !== 'undefined') {
    const btnCx = originRect.left + originRect.width / 2;
    const btnCy = originRect.top + originRect.height / 2;
    const dx = (btnCx - window.innerWidth / 2) * 0.18;
    const dy = (btnCy - window.innerHeight / 2) * 0.18;
    originStyle = `calc(50% + ${dx.toFixed(1)}px) calc(50% + ${dy.toFixed(1)}px)`;
  }

  const reduced =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const cardTone = night
    ? 'bg-[#101726]/86 text-[#ebe4d4] border-[#c8b282]/35'
    : 'bg-[#f6efe2]/88 text-[#2b241d] border-[#8b7355]/35';
  const mutedTone = night ? 'text-[#c8b282]/75' : 'text-[#6e5a42]/80';
  const frameLine = night ? 'rgba(200,178,130,0.34)' : 'rgba(139,115,85,0.34)';
  const medallionFill = night ? '#101726' : '#f6efe2';
  const edgeMask =
    'linear-gradient(to right, transparent, #000 22px, #000 calc(100% - 22px), transparent), linear-gradient(to bottom, transparent, #000 22px, #000 calc(100% - 22px), transparent)';

  return (
    <div
      class="fixed inset-0 z-60 flex items-center justify-center p-4"
      style={{
        backgroundColor: animOpen ? 'rgba(4, 7, 15, 0.34)' : 'rgba(4, 7, 15, 0)',
        backdropFilter: animOpen ? 'blur(3px)' : 'blur(0px)',
        transition: reduced
          ? 'background-color 120ms ease, opacity 120ms ease'
          : 'background-color 240ms ease, backdrop-filter 240ms ease',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="昼夜时间"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget && !confirming) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !confirming) onClose();
      }}
    >
      <div
        class={`relative flex w-[min(22.5rem,calc(100vw-2rem))] flex-col items-center gap-3.5 px-6 py-7 backdrop-blur-xl sm:w-[35.5rem] sm:flex-row sm:gap-7 sm:px-9 sm:py-8 ${cardTone}`}
        style={{
          borderWidth: '1px',
          borderStyle: 'solid',
          maskImage: edgeMask,
          WebkitMaskImage: edgeMask,
          maskComposite: 'intersect',
          WebkitMaskComposite: 'source-in',
          transformOrigin: originStyle,
          transform: animOpen ? 'scale(1)' : reduced ? 'scale(1)' : 'scale(0.93)',
          opacity: animOpen ? 1 : 0,
          transition: reduced
            ? 'opacity 120ms ease'
            : animOpen
              ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, background-color 650ms ease, color 650ms ease, border-color 650ms ease'
              : 'transform 190ms cubic-bezier(0.4, 0, 0.2, 1), opacity 170ms ease',
        }}
      >
        {/* Inner delicate 1px hairline ornamental frame + 4 corner ticks */}
        <span
          class="pointer-events-none absolute inset-3.5 border sm:inset-5"
          style={{ borderColor: frameLine }}
          aria-hidden="true"
        />
        <span
          class="pointer-events-none absolute left-2.5 top-2.5 h-2 w-2 border-l border-t sm:left-4 sm:top-4"
          style={{ borderColor: frameLine }}
          aria-hidden="true"
        />
        <span
          class="pointer-events-none absolute right-2.5 top-2.5 h-2 w-2 border-r border-t sm:right-4 sm:top-4"
          style={{ borderColor: frameLine }}
          aria-hidden="true"
        />
        <span
          class="pointer-events-none absolute bottom-2.5 left-2.5 h-2 w-2 border-b border-l sm:bottom-4 sm:left-4"
          style={{ borderColor: frameLine }}
          aria-hidden="true"
        />
        <span
          class="pointer-events-none absolute bottom-2.5 right-2.5 h-2 w-2 border-b border-r sm:bottom-4 sm:right-4"
          style={{ borderColor: frameLine }}
          aria-hidden="true"
        />

        {/* Left: Astrolabe Dial with Genshin-grade deep-space disc, 3 gears, hour & minute hands */}
        <div class="relative flex w-full max-w-[12.25rem] shrink-0 justify-center sm:w-auto sm:max-w-[15.5rem]">
          <svg
            ref={svgRef}
            role="img"
            aria-label="星盘昼夜时间表盘"
            viewBox="0 0 300 300"
            class={`aspect-square w-full max-w-[12.25rem] sm:h-[15.5rem] sm:w-[15.5rem] sm:max-w-[15.5rem] touch-none select-none ${confirming ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (confirming) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              beginDragAt(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              e.stopPropagation();
              if (dragging && !confirming) moveDragTo(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              if (!dragging) return;
              setDragging(false);
              lastAngleRef.current = null;
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }}
            onPointerCancel={() => {
              setDragging(false);
              lastAngleRef.current = null;
            }}
          >
            <defs>
              <clipPath id="td-sky-clip">
                <circle cx={DIAL_CX} cy={DIAL_CY} r="84" />
              </clipPath>
              <radialGradient id="td-sky-nebula" cx="42%" cy="38%" r="68%">
                <stop offset="0%" stopColor={night ? '#263a6c' : '#3a5d8e'} />
                <stop offset="45%" stopColor={night ? '#121d3c' : '#213a63'} />
                <stop offset="100%" stopColor={night ? '#060a16' : '#0f1b33'} />
              </radialGradient>
              <radialGradient id="td-nebula-glow" cx="65%" cy="62%" r="48%">
                <stop
                  offset="0%"
                  stopColor={night ? 'rgba(126, 98, 212, 0.24)' : 'rgba(108, 168, 232, 0.22)'}
                />
                <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
              </radialGradient>
              <radialGradient id="td-glass-shadow" cx="50%" cy="50%" r="50%">
                <stop offset="72%" stopColor="rgba(0, 0, 0, 0)" />
                <stop offset="92%" stopColor="rgba(2, 5, 14, 0.42)" />
                <stop offset="100%" stopColor="rgba(0, 0, 0, 0.72)" />
              </radialGradient>
              <linearGradient id="td-arc-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={night ? '#f4c77b' : '#d66b47'} />
                <stop offset="100%" stopColor={night ? '#7fa8e8' : '#c6462f'} />
              </linearGradient>
            </defs>

            {/* Outer astrolabe ring & 24h ticks */}
            <circle
              cx={DIAL_CX}
              cy={DIAL_CY}
              r={DIAL_R}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.24"
              strokeWidth="1"
            />
            <circle
              cx={DIAL_CX}
              cy={DIAL_CY}
              r="96"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.32"
              strokeWidth="1"
            />
            <circle
              cx={DIAL_CX}
              cy={DIAL_CY}
              r="85.5"
              fill="url(#td-sky-nebula)"
              stroke="#d2b072"
              strokeOpacity="0.52"
              strokeWidth="1.1"
            />

            {Array.from({ length: 24 }, (_, i) => {
              const a = ((i / 24) * 360 - 90) * (Math.PI / 180);
              const r1 = i % 6 === 0 ? 95 : 99;
              const r2 = 104;
              return (
                <line
                  key={i}
                  x1={DIAL_CX + Math.cos(a) * r1}
                  y1={DIAL_CY + Math.sin(a) * r1}
                  x2={DIAL_CX + Math.cos(a) * r2}
                  y2={DIAL_CY + Math.sin(a) * r2}
                  stroke="currentColor"
                  strokeOpacity={i % 6 === 0 ? '0.68' : '0.3'}
                  strokeWidth={i % 6 === 0 ? '1.3' : '0.8'}
                />
              );
            })}

            {/* Deep-space sky disc: nebula + gold ecliptic rings + constellations + multi-tint stars */}
            <g clipPath="url(#td-sky-clip)">
              <circle cx={DIAL_CX} cy={DIAL_CY} r="84" fill="url(#td-nebula-glow)" />

              <g transform={`rotate(${skyRot.toFixed(2)} ${DIAL_CX} ${DIAL_CY})`}>
                {/* Fine gold ecliptic & declination rings */}
                <circle
                  cx={DIAL_CX}
                  cy={DIAL_CY}
                  r="72"
                  fill="none"
                  stroke="#d2b072"
                  strokeOpacity="0.22"
                  strokeWidth="0.7"
                  strokeDasharray="2 4"
                />
                <circle
                  cx={DIAL_CX}
                  cy={DIAL_CY}
                  r="56"
                  fill="none"
                  stroke="#d2b072"
                  strokeOpacity="0.24"
                  strokeWidth="0.8"
                />
                <circle
                  cx={DIAL_CX}
                  cy={DIAL_CY}
                  r="36"
                  fill="none"
                  stroke="#d2b072"
                  strokeOpacity="0.14"
                  strokeWidth="0.7"
                />
                <ellipse
                  cx={DIAL_CX}
                  cy={DIAL_CY}
                  rx="75"
                  ry="48"
                  transform={`rotate(-22 ${DIAL_CX} ${DIAL_CY})`}
                  fill="none"
                  stroke="#e6c88a"
                  strokeOpacity="0.22"
                  strokeWidth="0.75"
                />
                <line
                  x1={DIAL_CX - 84}
                  y1={DIAL_CY}
                  x2={DIAL_CX + 84}
                  y2={DIAL_CY}
                  stroke="#d2b072"
                  strokeOpacity="0.14"
                  strokeWidth="0.65"
                />
                <line
                  x1={DIAL_CX}
                  y1={DIAL_CY - 84}
                  x2={DIAL_CX}
                  y2={DIAL_CY + 84}
                  stroke="#d2b072"
                  strokeOpacity="0.14"
                  strokeWidth="0.65"
                />

                {CONSTELLATIONS.map((c, idx) => (
                  <g key={idx}>
                    <polyline
                      points={c.pts.map(([x, y]) => `${x},${y}`).join(' ')}
                      fill="none"
                      stroke="#e8dcc0"
                      strokeOpacity="0.52"
                      strokeWidth="0.85"
                    />
                    {c.pts.map(([x, y], pi) => (
                      <circle key={pi} cx={x} cy={y} r="1.5" fill="#fff4d6" fillOpacity="0.92" />
                    ))}
                  </g>
                ))}

                {STAR_FIELD.map((st, si) => (
                  <g key={si}>
                    <circle cx={st.x} cy={st.y} r={st.r} fill={st.fill} fillOpacity={st.op} />
                    {st.sparkle && (
                      <path
                        d={`M ${st.x} ${st.y - 4.2} L ${st.x + 0.8} ${st.y - 0.8} L ${st.x + 4.2} ${st.y} L ${st.x + 0.8} ${st.y + 0.8} L ${st.x} ${st.y + 4.2} L ${st.x - 0.8} ${st.y + 0.8} L ${st.x - 4.2} ${st.y} L ${st.x - 0.8} ${st.y - 0.8} Z`}
                        fill={st.fill}
                        fillOpacity={st.op * 0.72}
                      />
                    )}
                  </g>
                ))}
              </g>

              {/* Recessed glass inner shadow + subtle top-left rim highlight */}
              <circle
                cx={DIAL_CX}
                cy={DIAL_CY}
                r="84"
                fill="url(#td-glass-shadow)"
                pointerEvents="none"
              />
              <path
                d={describeArc(DIAL_CX, DIAL_CY, 81, -155, -80)}
                fill="none"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="1.2"
                strokeLinecap="round"
                pointerEvents="none"
              />
            </g>

            {/* 3 interlocking brass gears */}
            <g transform={`translate(${DIAL_CX} ${DIAL_CY}) rotate(${gearMainRot.toFixed(2)})`}>
              <path
                d={gearMain}
                fill="rgba(198,162,102,0.16)"
                stroke="#d2b072"
                strokeOpacity="0.82"
                strokeWidth="1.05"
                fillRule="evenodd"
              />
              <circle r="19" fill="none" stroke="#d2b072" strokeOpacity="0.48" strokeWidth="0.9" />
            </g>
            <g
              transform={`translate(${DIAL_CX + 40} ${DIAL_CY - 30}) rotate(${gearTopRot.toFixed(2)})`}
            >
              <path
                d={gearTopRight}
                fill="rgba(198,162,102,0.14)"
                stroke="#d2b072"
                strokeOpacity="0.74"
                strokeWidth="1.0"
                fillRule="evenodd"
              />
            </g>
            <g
              transform={`translate(${DIAL_CX + 44} ${DIAL_CY + 24}) rotate(${gearBotRot.toFixed(2)})`}
            >
              <path
                d={gearBotRight}
                fill="rgba(198,162,102,0.14)"
                stroke="#d2b072"
                strokeOpacity="0.74"
                strokeWidth="1.0"
                fillRule="evenodd"
              />
            </g>

            {/* 4 cardinal medallions: Top Sunburst (12:00), Right Sunset Horizon (18:00), Bottom Crescent+Star (00:00), Left Sunrise Wave (06:00) */}
            {/* Top: Sunburst */}
            <g>
              <circle
                cx={DIAL_CX}
                cy={18}
                r="11.5"
                fill={medallionFill}
                stroke="currentColor"
                strokeOpacity="0.44"
                strokeWidth="1"
              />
              <circle
                cx={DIAL_CX}
                cy={18}
                r="3.4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
              />
              {Array.from({ length: 8 }, (_, ri) => {
                const a = (ri * Math.PI) / 4;
                const rOut = ri % 2 === 0 ? 7.8 : 6.5;
                return (
                  <line
                    key={ri}
                    x1={DIAL_CX + Math.cos(a) * 5.0}
                    y1={18 + Math.sin(a) * 5.0}
                    x2={DIAL_CX + Math.cos(a) * rOut}
                    y2={18 + Math.sin(a) * rOut}
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeLinecap="round"
                  />
                );
              })}
            </g>
            {/* Right: Sunset Horizon */}
            <g>
              <circle
                cx={282}
                cy={DIAL_CY}
                r="11.5"
                fill={medallionFill}
                stroke="currentColor"
                strokeOpacity="0.44"
                strokeWidth="1"
              />
              <path
                d={`M 277.5 ${DIAL_CY + 1} A 4.5 4.5 0 0 1 286.5 ${DIAL_CY + 1}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.15"
              />
              <line
                x1={275}
                y1={DIAL_CY + 1}
                x2={289}
                y2={DIAL_CY + 1}
                stroke="currentColor"
                strokeWidth="1.1"
                strokeLinecap="round"
              />
              <line
                x1={277.5}
                y1={DIAL_CY + 4}
                x2={286.5}
                y2={DIAL_CY + 4}
                stroke="currentColor"
                strokeOpacity="0.75"
                strokeWidth="1"
                strokeLinecap="round"
              />
              <line
                x1={280}
                y1={DIAL_CY + 6.5}
                x2={284}
                y2={DIAL_CY + 6.5}
                stroke="currentColor"
                strokeOpacity="0.55"
                strokeWidth="0.9"
                strokeLinecap="round"
              />
            </g>
            {/* Bottom: Crescent + Star */}
            <g>
              <circle
                cx={DIAL_CX}
                cy={282}
                r="11.5"
                fill={medallionFill}
                stroke="currentColor"
                strokeOpacity="0.44"
                strokeWidth="1"
              />
              <path
                d={`M ${DIAL_CX + 1} 276.8 A 5.2 5.2 0 1 0 ${DIAL_CX + 4.8} 284.8 A 4.1 4.1 0 1 1 ${DIAL_CX + 1} 276.8 Z`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.15"
                strokeLinejoin="round"
              />
              <path
                d={`M ${DIAL_CX + 4.8} 277.2 L ${DIAL_CX + 5.4} 278.8 L ${DIAL_CX + 7} 279.4 L ${DIAL_CX + 5.4} 280 L ${DIAL_CX + 4.8} 281.6 L ${DIAL_CX + 4.2} 280 L ${DIAL_CX + 2.6} 279.4 L ${DIAL_CX + 4.2} 278.8 Z`}
                fill="currentColor"
              />
            </g>
            {/* Left: Sunrise Wave */}
            <g>
              <circle
                cx={18}
                cy={DIAL_CY}
                r="11.5"
                fill={medallionFill}
                stroke="currentColor"
                strokeOpacity="0.44"
                strokeWidth="1"
              />
              <path
                d={`M 14 ${DIAL_CY + 1} A 4 4 0 0 1 22 ${DIAL_CY + 1}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.15"
              />
              <line
                x1={18}
                y1={DIAL_CY - 6.5}
                x2={18}
                y2={DIAL_CY - 4.2}
                stroke="currentColor"
                strokeWidth="1"
                strokeLinecap="round"
              />
              <line
                x1={13.5}
                y1={DIAL_CY - 4.2}
                x2={15.1}
                y2={DIAL_CY - 2.6}
                stroke="currentColor"
                strokeWidth="0.95"
                strokeLinecap="round"
              />
              <line
                x1={22.5}
                y1={DIAL_CY - 4.2}
                x2={20.9}
                y2={DIAL_CY - 2.6}
                stroke="currentColor"
                strokeWidth="0.95"
                strokeLinecap="round"
              />
              <path
                d={`M 11 ${DIAL_CY + 2.6} Q 14.5 ${DIAL_CY + 0.8} 18 ${DIAL_CY + 2.6} T 25 ${DIAL_CY + 2.6}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.1"
                strokeLinecap="round"
              />
            </g>

            {/* Glowing time delta arc (stays visible & shrinks smoothly during confirm sweep) */}
            {Math.abs(endDeg - arcStartDeg) > 1 && (
              <path
                d={describeArc(DIAL_CX, DIAL_CY, DIAL_R, arcStartDeg, endDeg)}
                fill="none"
                stroke="url(#td-arc-grad)"
                strokeWidth="2.6"
                strokeLinecap="round"
                pointerEvents="none"
              />
            )}

            {/* Fixed Start-Time Hour Pointer (stays anchored at current time; sweeps during confirm) */}
            <g
              transform={`translate(${DIAL_CX} ${DIAL_CY}) rotate(${(fixedDeg + 90).toFixed(2)})`}
              pointerEvents="none"
            >
              <path
                d="M 0 -86 L 2.4 -58 L 1.4 -14 L 1.6 15 L 0 20 L -1.6 15 L -1.4 -14 L -2.4 -58 Z"
                fill={night ? '#b8c8e2' : '#7a654a'}
                fillOpacity="0.62"
                stroke="#3a2c1c"
                strokeOpacity="0.55"
                strokeWidth="0.6"
                strokeLinejoin="round"
              />
            </g>

            {/* Draggable Target Hour Pointer (Genshin ornate golden spear hand showing range end) */}
            <g
              transform={`translate(${DIAL_CX} ${DIAL_CY}) rotate(${(targetDeg + 90).toFixed(2)})`}
              pointerEvents="none"
            >
              <path
                d="M 0 -98 L 4.8 -64 L 2.4 -16 L 2.6 16 L 0 22 L -2.6 16 L -2.4 -16 L -4.8 -64 Z"
                fill="#e6c88a"
                fillOpacity="0.98"
                stroke="#5c4220"
                strokeWidth="0.8"
                strokeLinejoin="round"
              />
              <polygon
                points="0,-82 4.8,-71 0,-60 -4.8,-71"
                fill="#fff4d6"
                stroke="#8a5a2b"
                strokeWidth="0.7"
              />
              <circle cx="0" cy="-71" r="1.4" fill="#c6462f" />
            </g>

            {/* Center pivot & outer glowing cursor */}
            <circle
              cx={DIAL_CX}
              cy={DIAL_CY}
              r="4.8"
              fill={medallionFill}
              stroke="#d2b072"
              strokeWidth="1.5"
              pointerEvents="none"
            />
            <circle cx={DIAL_CX} cy={DIAL_CY} r="1.6" fill="#d2b072" pointerEvents="none" />
            <circle
              cx={handleX}
              cy={handleY}
              r="11"
              fill={night ? 'rgba(244,199,123,0.24)' : 'rgba(198,70,47,0.18)'}
              pointerEvents="none"
            />
            <circle
              cx={handleX}
              cy={handleY}
              r="6.5"
              fill={night ? '#ebe4d4' : '#fff8ec'}
              stroke="#c6462f"
              strokeWidth="1.8"
              pointerEvents="none"
            />
          </svg>
        </div>

        {/* Hairline vertical divider */}
        <div
          class="hidden h-44 w-px sm:block"
          style={{ backgroundColor: frameLine }}
          aria-hidden="true"
        />

        {/* Right: Clean Time Readout + Confirm (fixed height with reserved day-shift slot) */}
        <div class="relative z-10 flex w-full flex-1 flex-col items-center justify-center gap-2 text-center sm:w-auto sm:gap-3">
          <div class="flex flex-col items-center gap-0.5">
            <span class={`text-xs ${mutedTone}`}>当前时间</span>
            <span class="font-mono text-2xl font-semibold tracking-wider tabular-nums sm:text-3xl">
              {formatHour(hour)}
            </span>
          </div>

          <span class={`text-xs sm:text-sm ${mutedTone}`} aria-hidden="true">
            ↓
          </span>

          <div class="flex flex-col items-center gap-0.5">
            <span class={`text-xs ${mutedTone}`}>调整至</span>
            <span class="font-mono text-2xl font-semibold tracking-wider tabular-nums sm:text-3xl">
              {formatHour(draftHour)}
            </span>
            <span class={`h-4 text-[11px] leading-4 tabular-nums ${mutedTone}`} aria-live="polite">
              {dayShiftLabel || '\u00A0'}
            </span>
          </div>

          <button
            type="button"
            disabled={confirming}
            class="mt-1 border px-7 py-1.5 text-sm tracking-widest transition-colors hover:border-accent hover:text-accent cursor-pointer disabled:opacity-60 disabled:cursor-default sm:mt-1.5"
            style={{ borderColor: frameLine }}
            onClick={() => onConfirm(draftHour, deltaHours)}
          >
            {confirming ? '流转中…' : '确认调整'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default TimeDial;
