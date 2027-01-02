import { requireElement } from '@shared/utils/dom';
import { readSession, STORAGE_KEYS, writeSession } from '@shared/utils/storage';
import { AZIMUTH_LABELS, DOOR_STAR_NODES } from './cosmos/nodes';
import { probeKeys } from './probes';
import { type DoorController, mountDoor } from './scene';

type Boot = {
  reach: (value: number, nextCap?: number) => void;
  done: (returning?: boolean) => void;
};
const boot = (window as unknown as { __boot?: Boot }).__boot;
boot?.reach(0.45, 0.66);

function pick<T extends Element>(selector: string): T {
  return requireElement<T>(document, selector);
}
const loaderRoot = pick<HTMLElement>('[data-warp]');
const loaderUI = {
  root: loaderRoot,
  art: loaderRoot.querySelector<SVGSVGElement>('[data-loader-art]'),
  fill: pick<HTMLElement>('[data-warp-fill]'),
  label: pick<HTMLElement>('[data-warp-label]'),
  pct: pick<HTMLElement>('[data-warp-pct]'),
};
const tag = (id: string) => ({
  line: pick<SVGPolylineElement>(`[data-tag-line="${id}"]`),
  dot: pick<SVGCircleElement>(`[data-tag-dot="${id}"]`),
  label: pick<HTMLElement>(`[data-tag-label="${id}"]`),
});
const starTag = (id: string) => ({
  line: pick<SVGPolylineElement>(`[data-star-line="${id}"]`),
  dot: pick<SVGCircleElement>(`[data-star-dot="${id}"]`),
  label: pick<HTMLElement>(`[data-star-label="${id}"]`),
});
const probes = probeKeys.map((key) => ({
  key,
  label: pick<HTMLElement>(`[data-terminal="${key}"] .terminal__title`).textContent ?? key,
  href: `/${key}/`,
  tag: tag(key),
  terminal: pick<HTMLElement>(`[data-terminal="${key}"]`),
}));

let controller: DoorController | undefined;
function showLinks() {
  if (document.documentElement.classList.contains('flat')) return;
  document.documentElement.classList.add('flat');
  controller?.dispose();
  boot?.done();
}
try {
  controller = mountDoor({
    onFailure: showLinks,
    canvas: pick<HTMLCanvasElement>('[data-stage]'),
    target: '/',
    veil: pick<HTMLElement>('[data-veil]'),
    copy: pick<HTMLElement>('[data-copy]'),
    hole: tag('hole'),
    base: tag('base'),
    probes,
    starmap: {
      miniBtn: pick<HTMLButtonElement>('[data-starmap-mini]'),
      miniCanvas: pick<HTMLCanvasElement>('[data-starmap-preview]'),
      layer: pick<HTMLElement>('[data-starmap-layer]'),
      nodeTags: DOOR_STAR_NODES.map((n) => ({ id: n.id, tag: starTag(n.id) })),
      azimuthLabels: AZIMUTH_LABELS.map((_, i) => pick<HTMLElement>(`[data-azimuth-label="${i}"]`)),
      scaleRoot: pick<HTMLElement>('[data-starmap-scale]'),
      scaleTrack: pick<HTMLElement>('[data-starmap-track]'),
      scaleThumb: pick<HTMLElement>('[data-starmap-thumb]'),
      scalePill: document.querySelector<HTMLElement>('[data-starmap-pill]') ?? undefined,
      barTitle: pick<HTMLElement>('[data-star-bar-title]'),
      barTitleSvg: pick<SVGSVGElement>('[data-star-bar-svg]'),
    },
    loader: loaderUI,
    hud: {
      guide: pick<HTMLElement>('[data-guide]'),
    },
    onProgress: (floor, cap) => boot?.reach(floor, cap),
    onReady: () => {
      const returning = readSession(STORAGE_KEYS.doorReady) === '1';
      writeSession(STORAGE_KEYS.doorReady, '1');
      boot?.done(returning);
    },
  });
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) controller?.dispose();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && !loaderRoot.hidden) {
      location.reload();
    }
  });
} catch (error) {
  console.warn('3D portal unavailable', error);
  showLinks();
}
