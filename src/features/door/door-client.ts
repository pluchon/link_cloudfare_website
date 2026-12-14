import { AZIMUTH_LABELS, DOOR_STAR_NODES } from '@shared/cosmos/starmap';
import { mountDoor, supportsWebGL2 } from '@/door/scene';

type Boot = { reach: (value: number, nextCap?: number) => void; done: () => void };
const boot = (window as unknown as { __boot?: Boot }).__boot;
boot?.reach(0.45, 0.66);

const pick = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const loaderUI = {
  root: pick<HTMLElement>('[data-warp]'),
  fill: pick<HTMLElement>('[data-warp-fill]'),
  label: pick<HTMLElement>('[data-warp-label]'),
  pct: pick<HTMLElement>('[data-warp-pct]'),
  stage: pick<HTMLElement>('[data-warp-stage]'),
  telemetry: pick<HTMLElement>('[data-warp-telemetry]'),
  status: pick<HTMLElement>('[data-warp-status]'),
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
const probes = ['project', 'tool', 'explore', 'daily', 'xiaomeng'].map((key) => ({
  key,
  label: pick<HTMLElement>(`[data-terminal="${key}"] .terminal__title`).textContent ?? key,
  href: `/${key}/`,
  tag: tag(key),
  terminal: pick<HTMLElement>(`[data-terminal="${key}"]`),
}));

if (supportsWebGL2()) {
  mountDoor({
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
      barCode: pick<HTMLElement>('[data-star-bar-code]'),
      barTitle: pick<HTMLElement>('[data-star-bar-title]'),
      barMeta: pick<HTMLElement>('[data-star-bar-meta]'),
    },
    loader: loaderUI,
    hud: {
      distance: pick<HTMLElement>('[data-distance]'),
      heading: pick<HTMLElement>('[data-heading]'),
      view: pick<HTMLElement>('[data-view]'),
      headingTape: pick<HTMLElement>('[data-heading-tape]'),
      pitchTape: pick<HTMLElement>('[data-pitch-tape]'),
      guide: pick<HTMLElement>('[data-guide]'),
    },
    onProgress: (floor, cap) => boot?.reach(floor, cap),
    onReady: () => boot?.done(),
  });
} else {
  document.documentElement.classList.add('flat');
  boot?.done();
}
