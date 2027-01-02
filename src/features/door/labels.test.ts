import { expect, it, vi } from 'vitest';
import { createLabelLayout, fixedPanelBounds, show, type Tag } from './labels';

function tag(offsetWidth: number): Tag {
  return {
    label: { offsetWidth, offsetHeight: 26, style: {} },
    line: { style: {}, setAttribute: vi.fn() },
    dot: { style: {}, setAttribute: vi.fn() },
  } as unknown as Tag;
}

function bounds({ label }: Tag) {
  const [left, top] = label.style.transform.match(/-?[\d.]+/g)?.map(Number) ?? [];
  return { left, top, right: left + label.offsetWidth, bottom: top + label.offsetHeight };
}

it('keeps the terminal caption clear of the mini map and frees the space next frame', () => {
  const layout = createLabelLayout(
    { clientWidth: 848, clientHeight: 520 } as HTMLCanvasElement,
    tag(150),
    () => true,
  );
  const probe = tag(34);
  layout.measure(probe);
  layout.beginFrame({ left: 610, right: 848, top: 0, bottom: 204 });
  layout.drawTag(probe, 604, 221, 18);
  expect(bounds(probe).right).toBeLessThan(610);
  layout.beginFrame();
  layout.drawTag(probe, 604, 221, 18);
  expect(bounds(probe).left).toBeGreaterThan(610);
});

it('reserves the fully expanded mini map when entering an outer galaxy', () => {
  const hole = tag(111);
  const layout = createLabelLayout(
    { clientWidth: 848, clientHeight: 520 } as HTMLCanvasElement,
    hole,
    () => true,
  );
  const mini = fixedPanelBounds({
    offsetLeft: 572,
    offsetTop: 15,
    offsetWidth: 250,
    offsetHeight: 145,
  } as HTMLElement);
  layout.measure(hole);
  layout.beginFrame(mini);
  layout.drawTag(hole, 535, 149, 42);
  expect(bounds(hole).right).toBeLessThan(mini.left);
});

it('removes hidden links from keyboard navigation until they reappear', () => {
  const probe = tag(34);
  show(probe, false);
  expect(probe.label.inert).toBe(true);
  show(probe, true);
  expect(probe.label.inert).toBe(false);
});

it.each([
  [848, 520],
  [375, 720],
  [320, 568],
])(
  'separates overlapping orbits and keeps labels in bounds at %d x %d',
  (clientWidth, clientHeight) => {
    const hole = tag(150);
    const tags = [hole, ...Array.from({ length: 6 }, () => tag(34))];
    const canvas = { clientWidth, clientHeight } as HTMLCanvasElement;
    const layout = createLabelLayout(canvas, hole, () => true);
    tags.forEach(layout.measure);
    for (const [x, y] of [
      [0.6, 0.49],
      [0.07, 0.05],
      [0.93, 0.88],
      [0.6, 0.49],
    ]) {
      layout.beginFrame();
      layout.drawTag(hole, clientWidth / 2 + 21, clientHeight / 2 - 21, 42);
      tags.slice(1).forEach((item, i) => {
        const ax = clientWidth * x + i * 3;
        layout.drawTag(item, ax, clientHeight * y, 18);
        expect(item.dot.setAttribute).toHaveBeenCalledWith('cx', String(Math.round(ax * 10) / 10));
      });
      const boxes = tags.map(bounds);
      for (const [i, a] of boxes.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(0);
        expect(a.top).toBeGreaterThanOrEqual(0);
        expect(a.right).toBeLessThanOrEqual(clientWidth - 52);
        expect(a.bottom).toBeLessThanOrEqual(clientHeight);
        for (const b of boxes.slice(i + 1)) {
          expect(
            a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          ).toBe(true);
        }
      }
    }
  },
);
