// 屏幕上的一组标注：引线、端点圈、文字
export interface Tag {
  line: SVGPolylineElement;
  dot: SVGCircleElement;
  label: HTMLElement;
}

export function show(tag: Tag, on: boolean) {
  const v = on ? '1' : '0';
  if (tag.label.style.opacity === v) return;
  tag.line.style.opacity = v;
  tag.dot.style.opacity = v;
  tag.label.style.opacity = v;
  tag.label.style.pointerEvents = on ? '' : 'none';
  tag.label.inert = !on;
}

type Bounds = { left: number; top: number; right: number; bottom: number };

// 缩略窗从右上角缩放。布局需要预留展开后的区域，不能缓存动画途中的投影尺寸。
export function fixedPanelBounds(panel: HTMLElement): Bounds {
  const { offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight } = panel;
  return { left, top, right: left + offsetWidth, bottom: top + offsetHeight };
}

const directions = [-1, 1] as const;

export function createLabelLayout(
  canvas: HTMLCanvasElement,
  hole: Tag,
  reserveScale: () => boolean,
) {
  const sizes = new WeakMap<Tag, { width: number; height: number }>();
  const tagLayoutCache = new WeakMap<Tag, string>();
  const occupied: Bounds[] = [];
  let count = 0;
  let right = 0;
  let bottom = 0;

  function reserve(left: number, top: number, right: number, bottom: number) {
    const slot = occupied[count++];
    if (!slot) {
      occupied.push({ left, top, right, bottom });
      return;
    }
    slot.left = left;
    slot.top = top;
    slot.right = right;
    slot.bottom = bottom;
  }

  function fits(x: number, y: number, width: number, height: number) {
    if (y < 8 || y + height > bottom) return false;
    for (let i = 0; i < count; i++) {
      const box = occupied[i];
      if (
        x < box.right + 6 &&
        x + width + 6 > box.left &&
        y < box.bottom + 4 &&
        y + height + 4 > box.top
      )
        return false;
    }
    return true;
  }

  function drawTag(tag: Tag, axRaw: number, ayRaw: number, rise: number) {
    const ax = Math.round(axRaw * 10) / 10;
    const ay = Math.round(ayRaw * 10) / 10;
    const { width, height } = sizes.get(tag) ?? { width: 120, height: 26 };
    const limit = Math.max(12, right - width);
    const preferred = ax + rise + 4 + width <= right ? 1 : -1;
    let lx = 0;
    let ly = 0;
    // Search both sides, then the next rows. Only move the caption, never the projected dot.
    placement: for (let row = 0; row * (height + 6) < bottom; row++) {
      for (const vertical of directions) {
        const distance = rise + row * (height + 6);
        ly = Math.round((ay + vertical * distance - (vertical < 0 ? height : 0)) * 10) / 10;
        for (let attempt = 0; attempt < 2; attempt++) {
          const side = attempt === 0 ? preferred : -preferred;
          const x = side > 0 ? ax + rise + 4 : ax - rise - width - 4;
          lx = Math.round(Math.min(limit, Math.max(12, x)) * 10) / 10;
          if (fits(lx, ly, width, height)) break placement;
        }
      }
    }
    ly = Math.min(Math.max(8, ly), bottom - height);
    reserve(lx, ly, lx + width, ly + height);
    const by = ly < ay ? ly + height : ly;
    const left = lx - 4;
    const end = lx + width + 4;
    const bx = Math.min(end, Math.max(left, ax));
    const ex = bx === left ? end : bx === end ? left : bx;
    if (tag === hole)
      reserve(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));
    const points = `${ax},${ay} ${bx},${by} ${ex},${by}`;
    const cacheKey = `${lx}|${ly}|${points}`;
    if (tagLayoutCache.get(tag) === cacheKey) return;
    tagLayoutCache.set(tag, cacheKey);
    tag.line.setAttribute('points', points);
    tag.dot.setAttribute('cx', String(ax));
    tag.dot.setAttribute('cy', String(ay));
    tag.label.style.transform = `translate(${lx}px, ${ly}px)`;
  }

  return {
    measure(tag: Tag) {
      sizes.set(tag, { width: tag.label.offsetWidth, height: tag.label.offsetHeight });
    },
    beginFrame(mini?: Bounds, title?: Bounds) {
      count = 0;
      const w = canvas.clientWidth;
      right = w - (reserveScale() ? (w < 600 ? 56 : 96) : 16);
      bottom = canvas.clientHeight - 46;
      if (mini) reserve(mini.left, mini.top, mini.right, mini.bottom);
      if (title) reserve(title.left, title.top, title.right, title.bottom);
    },
    drawTag,
  };
}
