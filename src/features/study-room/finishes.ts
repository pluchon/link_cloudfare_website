import { requireContext2D } from '@shared/utils/dom';
import * as THREE from 'three';

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = requireContext2D(canvas);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { ctx, map };
}

/** A shared, seamless pigment layer. Baked shadows use the model's second UV set. */
export function makeWoodGrain() {
  const { ctx, map } = surface(512, 512);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  ctx.fillStyle = '#fffaf4';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = -4; i <= 132; i++) {
    const row = (i + 128) % 128;
    const bend = Math.sin((row * Math.PI) / 8);
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 8) {
      const a = (x * Math.PI) / 256;
      const y =
        i * 4 +
        6 * Math.sin(a + bend) +
        3 * Math.sin(2 * a + (row * Math.PI) / 32) +
        Math.sin(4 * a + row) +
        0.38 * Math.sin(a * 14 + row);
      ctx.lineTo(x, y);
    }
    ctx.lineWidth = 1.5 + Math.sin(row * 2.6);
    ctx.strokeStyle = row % 7 ? 'rgba(118,62,32,0.13)' : 'rgba(132,70,38,0.23)';
    ctx.stroke();
  }
  return map;
}

export function spineRuns(title: string) {
  const subtitle = title.replace(/^(?:硅基计划\s+\S+\s+|日常生活\s*[-—]\s*)/, '').trim() || title;
  const tokens = subtitle.match(/[a-zA-Z0-9]+(?:[-.+#][a-zA-Z0-9]*)*|[^\s]/gu) ?? [];
  const runs: { text: string; latin: boolean; advance: number }[] = [];
  let remaining = 238;
  for (const [i, token] of tokens.entries()) {
    const latin = /^[a-z0-9]/i.test(token);
    const advance = latin ? 10 + token.length * 13 : 32;
    if (advance > remaining - (i < tokens.length - 1 ? 20 : 0)) {
      const fit = Math.floor((remaining - 30) / 13);
      if (latin && fit >= 3)
        runs.push({ text: token.slice(0, fit), latin, advance: 10 + fit * 13 });
      runs.push({ text: '⋮', latin: false, advance: 20 });
      break;
    }
    runs.push({ text: token, latin, advance });
    remaining -= advance;
  }
  return runs;
}

export function makeSpine(title: string, color: THREE.Color) {
  const { ctx, map } = surface(96, 384);
  ctx.fillStyle = color.getStyle();
  ctx.fillRect(0, 0, 96, 384);
  const ink = color.g > 0.32 ? '#32190f' : '#ffe1a0';
  // Paint both raised bands into the binding, saving two draws per book.
  const foil = ctx.createLinearGradient(0, 0, 96, 0);
  foil.addColorStop(0, '#8e562e');
  foil.addColorStop(0.46, '#ffda88');
  foil.addColorStop(0.65, '#b37a36');
  foil.addColorStop(1, '#704028');
  ctx.fillStyle = foil;
  for (const y of [56, 320]) ctx.fillRect(0, y, 96, 7);
  ctx.fillStyle = ink;
  for (const y of [25, 51, 56, 326, 331, 357]) ctx.fillRect(0, y, 96, 2);
  ctx.globalAlpha = 0.48;
  for (const x of [21, 74]) ctx.fillRect(x, 56, 1, 270);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const runs = spineRuns(title);
  let top = 192 - runs.reduce((total, run) => total + run.advance, 0) / 2;
  for (const { text, latin, advance } of runs) {
    ctx.save();
    ctx.translate(48, top + advance / 2);
    if (latin) ctx.rotate(Math.PI / 2);
    ctx.font = latin ? 'bold 21px Georgia, serif' : 'bold 30px "KaiTi", "SimSun", serif';
    ctx.fillText(text, 0, 0, latin ? advance - 6 : 38);
    ctx.restore();
    top += advance;
  }
  for (const y of [38, 345]) {
    ctx.save();
    ctx.translate(48, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-6, -6, 12, 12);
    ctx.restore();
  }
  return map;
}
