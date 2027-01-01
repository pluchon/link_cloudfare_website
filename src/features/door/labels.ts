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
}

export function createLabelLayout(
  canvas: HTMLCanvasElement,
  hole: Tag,
  reserveScale: () => boolean,
) {
  const labelWidth = new Map<HTMLElement, number>();
  const tagLayoutCache = new WeakMap<Tag, string>();
  let holeLabelTop = Number.NEGATIVE_INFINITY;
  function drawTag(tag: Tag, axRaw: number, ayRaw: number, rise: number) {
    const ax = Math.round(axRaw * 10) / 10;
    const ay = Math.round(ayRaw * 10) / 10;
    const w = canvas.clientWidth;
    const labelW = labelWidth.get(tag.label) ?? 120;
    const run = labelW + 8;
    const margin = 16;
    const right = w - (reserveScale() && w < 600 ? 52 : margin);
    let points: string;
    let lx: number;
    let ly: number;
    if (ax + rise + run < right || ax - rise - run > margin) {
      const sx = ax + rise + run < right ? 1 : -1;
      const bx = Math.round((ax + sx * rise) * 10) / 10;
      const by = Math.round((ay - rise) * 10) / 10;
      const ex = Math.round((bx + sx * run) * 10) / 10;
      points = `${ax},${ay} ${bx},${by} ${ex},${by}`;
      lx = sx > 0 ? bx + 4 : ex + 4;
      ly = by - 26;
    } else {
      const by = Math.round((ay - rise - 10) * 10) / 10;
      points = `${ax},${ay} ${ax},${by}`;
      lx = ax - labelW / 2;
      ly = by - 28;
    }
    lx = Math.round(Math.max(margin, Math.min(lx, right - labelW)) * 10) / 10;
    ly = Math.round(ly * 10) / 10;
    if (tag === hole) holeLabelTop = ly;
    else if (w < 600 && Math.abs(ly - holeLabelTop) < 28) {
      ly = Math.round((holeLabelTop - 30) * 10) / 10;
      const midY = Math.round((ly + 24) * 10) / 10;
      const endX = Math.round((lx + labelW / 2) * 10) / 10;
      points = `${ax},${ay} ${ax},${midY} ${endX},${midY}`;
    }
    const cacheKey = `${ax}|${ay}|${lx}|${ly}|${points}`;
    if (tagLayoutCache.get(tag) === cacheKey) return;
    tagLayoutCache.set(tag, cacheKey);
    tag.line.setAttribute('points', points);
    tag.dot.setAttribute('cx', String(ax));
    tag.dot.setAttribute('cy', String(ay));
    tag.label.style.transform = `translate(${lx}px, ${ly}px)`;
  }

  return {
    measure(tag: Tag) {
      labelWidth.set(tag.label, tag.label.offsetWidth);
    },
    beginFrame() {
      holeLabelTop = Number.NEGATIVE_INFINITY;
    },
    drawTag,
  };
}
