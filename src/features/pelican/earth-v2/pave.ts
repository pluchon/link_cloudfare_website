import { mulberry32 } from '@shared/utils/prng';
// 每个场景专属的路面（2026-11-14 用户要「每一个场景你都可以自己设计一个场景专属路面」）。
// 一张画布现画的贴图盖在路面上：贴图的颜色是要盖上去的东西（砖缝、木板缝、落叶、花瓣、积雪、霓虹线……），
// 透明度是盖多少，没画到的地方透明，露出路面本来的颜色。路面的底色还是场景的 road，所以同一种路面换个底色也能用。
// 贴图横着管 16 米（整条路 12 米宽都在里面，左右车道、车辙能对准），顺着路管 8 米，四边接得上，一路铺下去

import * as THREE from 'three';

export type Pave =
  | 'asphalt'
  | 'patched'
  | 'sandy'
  | 'leaves'
  | 'petals'
  | 'brick'
  | 'dirt'
  | 'sandstone'
  | 'planks'
  | 'neon'
  | 'ice'
  | 'snow'
  | 'cobble'
  | 'flagstone'
  | 'gravel'
  | 'crystal'
  | 'slab';

// 贴图横着、顺着各管多少米
export const PAVE_ACROSS = 16;
export const PAVE_ALONG = 8;
// 每米多少像素
const PX = 32;
const W = PAVE_ACROSS * PX;
const H = PAVE_ALONG * PX;
// 路面中线、三条车道中线在贴图上的横坐标
const MID = W / 2;
const LANES = [MID - 4 * PX, MID, MID + 4 * PX];
const EDGE = 6 * PX;

type Ctx = CanvasRenderingContext2D;

// 画在贴图边上的东西，在对面再画一份，铺开来接缝处是连着的
function wrapped(draw: (dx: number, dy: number) => void): void {
  for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) draw(dx, dy);
}

function dot(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  wrapped((dx, dy) => {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
    ctx.fill();
  });
}

function soft(ctx: Ctx, x: number, y: number, r: number, rgb: string, alpha: number): void {
  wrapped((dx, dy) => {
    const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
  });
}

function speckle(
  ctx: Ctx,
  random: () => number,
  count: number,
  rgb: string,
  alpha: number,
  size: number,
): void {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = `rgba(${rgb},${(alpha * (0.4 + random() * 0.6)).toFixed(3)})`;
    const s = size * (0.5 + random());
    ctx.fillRect(random() * W, random() * H, s, s);
  }
}

// 一片小叶子或花瓣：转个随机的角度，椭圆
function flake(
  ctx: Ctx,
  x: number,
  y: number,
  long: number,
  wide: number,
  angle: number,
  color: string,
): void {
  ctx.fillStyle = color;
  wrapped((dx, dy) => {
    ctx.beginPath();
    ctx.ellipse(x + dx, y + dy, long, wide, angle, 0, Math.PI * 2);
    ctx.fill();
  });
}

// 一道弯弯曲曲的裂缝
function crack(
  ctx: Ctx,
  random: () => number,
  x: number,
  y: number,
  steps: number,
  color: string,
  width: number,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  let angle = random() * Math.PI * 2;
  const points: Array<[number, number]> = [[x, y]];
  for (let i = 0; i < steps; i += 1) {
    angle += (random() - 0.5) * 1.2;
    const len = 6 + random() * 10;
    const [px, py] = points[points.length - 1];
    points.push([px + Math.cos(angle) * len, py + Math.sin(angle) * len]);
  }
  wrapped((dx, dy) => {
    ctx.beginPath();
    points.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(px + dx, py + dy);
      else ctx.lineTo(px + dx, py + dy);
    });
    ctx.stroke();
  });
}

// 一块块石头、砖、木板：先整张铺上缝的颜色，再把每一块挖空（露出路面本色），最后给每一块抹一点深浅
function stones(
  ctx: Ctx,
  random: () => number,
  blocks: Array<[number, number, number, number]>,
  gap: string,
  round: number,
  shade: number,
): void {
  ctx.fillStyle = gap;
  ctx.fillRect(0, 0, W, H);
  for (const [x, y, w, h] of blocks) {
    const tone = random();
    wrapped((dx, dy) => {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.roundRect(x + dx, y + dy, w, h, round);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle =
        tone < 0.5
          ? `rgba(0,0,0,${(shade * (0.5 - tone) * 2).toFixed(3)})`
          : `rgba(255,255,255,${(shade * 0.7 * (tone - 0.5) * 2).toFixed(3)})`;
      ctx.beginPath();
      ctx.roundRect(x + dx, y + dy, w, h, round);
      ctx.fill();
    });
  }
}

// 一行行的块：每行高 rowH，每块宽在 [minW, maxW] 之间随机，行与行之间错开。宽高都按像素，整行加起来正好是贴图宽
function rows(
  random: () => number,
  rowH: number,
  minW: number,
  maxW: number,
  inset: number,
): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let y = 0; y < H; y += rowH) {
    let x = random() * maxW;
    const start = x;
    while (x < start + W) {
      const w = Math.min(minW + random() * (maxW - minW), start + W - x);
      if (w > 3) out.push([(x % W) + inset / 2, y + inset / 2, w - inset, rowH - inset]);
      x += w;
    }
  }
  return out;
}

const PAINTERS: Record<Pave, (ctx: Ctx, random: () => number) => void> = {
  // 沥青：深浅不一的小颗粒
  asphalt: (ctx, random) => {
    speckle(ctx, random, 2600, '0,0,0', 0.16, 2);
    speckle(ctx, random, 1200, '255,255,255', 0.08, 1.5);
  },
  // 老沥青：补过的几块深色补丁，几道细裂缝
  patched: (ctx, random) => {
    PAINTERS.asphalt(ctx, random);
    for (let i = 0; i < 4; i += 1) {
      const x = random() * W;
      const y = random() * H;
      const w = (1.2 + random() * 2.4) * PX;
      const h = (0.8 + random() * 1.6) * PX;
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      wrapped((dx, dy) => ctx.fillRect(x + dx, y + dy, w, h));
    }
    for (let i = 0; i < 7; i += 1)
      crack(ctx, random, random() * W, random() * H, 6, 'rgba(0,0,0,0.35)', 1.2);
  },
  // 海边的路：压实的暖色海滨砂石小道，路边吹来细腻金沙
  sandy: (ctx, random) => {
    for (let i = 0; i < 36; i += 1) {
      soft(
        ctx,
        random() * W,
        random() * H,
        (0.5 + random() * 1.1) * PX,
        random() < 0.5 ? '252,236,198' : '150,118,82',
        0.14 + random() * 0.14,
      );
    }
    for (const lane of LANES) {
      for (const off of [-0.65, 0.65]) {
        const x = lane + off * PX;
        const g = ctx.createLinearGradient(x - 10, 0, x + 10, 0);
        g.addColorStop(0, 'rgba(130,98,66,0)');
        g.addColorStop(0.5, 'rgba(130,98,66,0.22)');
        g.addColorStop(1, 'rgba(130,98,66,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - 10, 0, 20, H);
      }
    }
    for (let i = 0; i < 28; i += 1) {
      const side = random() < 0.5 ? -1 : 1;
      const x = MID + side * (EDGE - random() * random() * 3.6 * PX);
      soft(
        ctx,
        x,
        random() * H,
        (0.7 + random() * 1.2) * PX,
        '248,230,188',
        0.38 + random() * 0.28,
      );
    }
    speckle(ctx, random, 900, '245,228,192', 0.38, 1.8);
    speckle(ctx, random, 500, '118,92,64', 0.18, 1.5);
  },
  // 秋天的路：温暖林间土路铺满落叶，车辙处较浅、路边枫叶银杏叶更密
  leaves: (ctx, random) => {
    PAINTERS.dirt(ctx, random);
    const colors = [
      'rgba(232,116,44,0.92)',
      'rgba(212,72,42,0.9)',
      'rgba(244,188,62,0.92)',
      'rgba(176,94,48,0.86)',
    ];
    for (let i = 0; i < 180; i += 1) {
      const x = random() * W;
      const lane = Math.min(...LANES.map((l) => Math.abs(x - l)));
      if (lane < 0.65 * PX && random() < 0.72) continue;
      flake(
        ctx,
        x,
        random() * H,
        4 + random() * 4.5,
        2.5 + random() * 2.2,
        random() * Math.PI,
        colors[Math.floor(random() * colors.length)],
      );
    }
  },
  // 樱花大道：浅色方石板，缝里、石板上落着樱花瓣
  petals: (ctx, random) => {
    const blocks: Array<[number, number, number, number]> = [];
    for (let y = 0; y < H; y += PX) {
      const shift = (y / PX) % 2 ? PX / 2 : 0;
      for (let x = shift; x < W + shift; x += PX) blocks.push([(x % W) + 1, y + 1, PX - 2, PX - 2]);
    }
    stones(ctx, random, blocks, 'rgba(60,50,60,0.3)', 2, 0.12);
    const colors = ['rgba(247,182,204,0.95)', 'rgba(252,214,226,0.95)', 'rgba(240,150,180,0.9)'];
    for (let i = 0; i < 220; i += 1)
      flake(
        ctx,
        random() * W,
        random() * H,
        3 + random() * 2.5,
        2 + random() * 1.5,
        random() * Math.PI,
        colors[Math.floor(random() * 3)],
      );
  },
  // 花田的乡间小路：红砖，一行行错开，浅色的灰缝
  brick: (ctx, random) => {
    const blocks: Array<[number, number, number, number]> = [];
    const bw = 0.5 * PX;
    const bh = 0.25 * PX;
    for (let y = 0; y < H; y += bh) {
      const shift = (y / bh) % 2 ? bw / 2 : 0;
      for (let x = shift; x < W + shift; x += bw) blocks.push([(x % W) + 1, y + 1, bw - 2, bh - 2]);
    }
    stones(ctx, random, blocks, 'rgba(232,220,200,0.6)', 1, 0.22);
  },
  // 田野与林间土路：温润压实泥土、自然车辙、细小碎石与路边柔草过渡
  dirt: (ctx, random) => {
    for (let i = 0; i < 48; i += 1) {
      soft(
        ctx,
        random() * W,
        random() * H,
        (0.45 + random() * 1.15) * PX,
        random() < 0.5 ? '86,58,34' : '246,226,192',
        0.1 + random() * 0.1,
      );
    }
    // Natural compacted dirt wheel tracks along lanes
    for (const lane of LANES) {
      for (const off of [-0.62, 0.62]) {
        const x = lane + off * PX;
        const g = ctx.createLinearGradient(x - 11, 0, x + 11, 0);
        g.addColorStop(0, 'rgba(62,40,22,0)');
        g.addColorStop(0.5, 'rgba(62,40,22,0.24)');
        g.addColorStop(1, 'rgba(62,40,22,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - 11, 0, 22, H);
      }
      // Subtle sun-baked lighter crown between tracks
      const cg = ctx.createLinearGradient(lane - 12, 0, lane + 12, 0);
      cg.addColorStop(0, 'rgba(246,228,194,0)');
      cg.addColorStop(0.5, 'rgba(246,228,194,0.16)');
      cg.addColorStop(1, 'rgba(246,228,194,0)');
      ctx.fillStyle = cg;
      ctx.fillRect(lane - 12, 0, 24, H);
    }
    // Soft grassy/clover shoulder fringes at road edges
    for (const side of [-1, 1]) {
      for (let i = 0; i < 22; i += 1) {
        const x = MID + side * (EDGE - random() * random() * 1.5 * PX);
        soft(
          ctx,
          x,
          random() * H,
          (0.35 + random() * 0.65) * PX,
          '118,154,78',
          0.32 + random() * 0.25,
        );
      }
    }
    // Fine pebbles and organic soil grain
    speckle(ctx, random, 1200, '72,48,28', 0.2, 1.8);
    speckle(ctx, random, 800, '240,218,184', 0.22, 1.6);
    ctx.lineCap = 'round';
    for (let i = 0; i < 240; i += 1) {
      const x = random() * W;
      const y = random() * H;
      const a = random() * Math.PI;
      ctx.strokeStyle = random() < 0.55 ? 'rgba(116,84,48,0.45)' : 'rgba(92,118,62,0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
      ctx.stroke();
    }
  },
  // 沙漠原野与峡谷土沙道：被风吹出波纹的压实沙路、车辙与裸露红砂岩碎砾
  sandstone: (ctx, random) => {
    // Wind-rippled sand bands across road
    for (let y = 0; y < H; y += 12) {
      const g = ctx.createLinearGradient(0, y, 0, y + 12);
      g.addColorStop(0, 'rgba(255,226,178,0)');
      g.addColorStop(0.5, `rgba(255,226,178,${(0.08 + random() * 0.08).toFixed(3)})`);
      g.addColorStop(1, 'rgba(130,74,36,0.08)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, W, 12);
    }
    for (let i = 0; i < 34; i += 1) {
      soft(
        ctx,
        random() * W,
        random() * H,
        (0.55 + random() * 1.2) * PX,
        random() < 0.5 ? '248,216,162' : '164,86,44',
        0.2 + random() * 0.16,
      );
    }
    for (const lane of LANES) {
      for (const off of [-0.62, 0.62]) {
        const x = lane + off * PX;
        const g = ctx.createLinearGradient(x - 10, 0, x + 10, 0);
        g.addColorStop(0, 'rgba(110,60,28,0)');
        g.addColorStop(0.5, 'rgba(110,60,28,0.22)');
        g.addColorStop(1, 'rgba(110,60,28,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - 10, 0, 20, H);
      }
    }
    for (let i = 0; i < 40; i += 1) {
      const side = random() < 0.5 ? -1 : 1;
      const x = MID + side * (EDGE - random() * random() * 2.5 * PX);
      dot(ctx, x, random() * H, 1.5 + random() * 2.8, 'rgba(154,84,48,0.36)');
    }
    speckle(ctx, random, 900, '112,68,34', 0.18, 1.8);
    speckle(ctx, random, 700, '252,226,184', 0.26, 1.6);
  },
  // 海边栈桥：横着铺的木板，每块深浅不一，板与板之间一道缝，接头错开，钉子两颗一对
  planks: (ctx, random) => {
    const board = 0.25 * PX;
    for (let y = 0; y < H; y += board) {
      ctx.fillStyle =
        random() < 0.5
          ? `rgba(0,0,0,${(random() * 0.16).toFixed(3)})`
          : `rgba(255,236,210,${(random() * 0.1).toFixed(3)})`;
      ctx.fillRect(0, y, W, board);
      ctx.fillStyle = 'rgba(20,12,8,0.55)';
      ctx.fillRect(0, y, W, 1.5);
      // 木纹：顺着木板几道细线
      for (let k = 0; k < 3; k += 1) {
        ctx.fillStyle = 'rgba(0,0,0,0.07)';
        ctx.fillRect(0, y + 2 + random() * (board - 3), W, 1);
      }
      let x = random() * 3 * PX;
      while (x < W) {
        ctx.fillStyle = 'rgba(20,12,8,0.5)';
        ctx.fillRect(x, y, 1.5, board);
        dot(ctx, x + 4, y + board * 0.3, 0.9, 'rgba(30,30,36,0.7)');
        dot(ctx, x + 4, y + board * 0.7, 0.9, 'rgba(30,30,36,0.7)');
        x += (2 + random() * 2.5) * PX;
      }
    }
  },
  // 霓虹都市：雨后赛博朋克湿滑柏油路——深邃夜色基底、双侧高对比霓虹灯带、发光猫眼道钉、箭头导引光带与缤纷路灯水洼倒影
  neon: (ctx, random) => {
    ctx.fillStyle = 'rgba(34,40,72,0.86)';
    ctx.fillRect(0, 0, W, H);
    // Subtle dark wet asphalt sheen patches
    for (let i = 0; i < 28; i += 1) {
      soft(
        ctx,
        random() * W,
        random() * H,
        (0.55 + random() * 1.0) * PX,
        random() < 0.5 ? '22,28,58' : '54,38,94',
        0.24 + random() * 0.14,
      );
    }
    // Rich warm-gold, cyan & magenta streetlamp pools cast across the wet asphalt from both curbs
    for (let i = 0; i < 8; i += 1) {
      const y = (i / 8) * H + 12;
      const side = i % 2 === 0 ? -1 : 1;
      const lx = MID + side * (EDGE - 1.15 * PX);
      const col =
        i % 4 === 0
          ? '102,240,255'
          : i % 4 === 1
            ? '255,112,216'
            : i % 4 === 2
              ? '255,204,116'
              : '176,138,255';
      for (const dy of [-H, 0, H]) {
        const g = ctx.createRadialGradient(lx, y + dy, 0, lx, y + dy, 3.4 * PX);
        g.addColorStop(0, `rgba(${col},0.56)`);
        g.addColorStop(0.45, `rgba(${col},0.22)`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, y + dy - 3.4 * PX, W, 6.8 * PX);
      }
    }
    // Rain-slick puddle reflections in vibrant multi-color cyberpunk palette (cyan, magenta, violet, amber)
    const reflections = ['84,244,255', '255,96,208', '186,126,255', '255,202,96', '92,255,196'];
    for (let i = 0; i < 36; i += 1) {
      const rx = MID + (random() * 2 - 1) * (EDGE - 0.6 * PX);
      const ry = random() * H;
      const rw = (0.28 + random() * 0.54) * PX;
      const rh = (0.7 + random() * 1.6) * PX;
      const col = reflections[Math.floor(random() * reflections.length)];
      for (const dy of [-H, 0, H]) {
        const g = ctx.createRadialGradient(rx, ry + dy, 0, rx, ry + dy, rh);
        g.addColorStop(0, `rgba(${col},0.58)`);
        g.addColorStop(0.5, `rgba(${col},0.22)`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.save();
        ctx.translate(rx, ry + dy);
        ctx.scale(rw / rh, 1);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rh, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    // Luminous dashed center guide + subtle glowing forward chevrons
    for (let y = 12; y < H; y += 64) {
      const cg = ctx.createLinearGradient(MID - 12, 0, MID + 12, 0);
      cg.addColorStop(0, 'rgba(104,244,255,0)');
      cg.addColorStop(0.5, 'rgba(104,244,255,0.48)');
      cg.addColorStop(1, 'rgba(104,244,255,0)');
      ctx.fillStyle = cg;
      ctx.fillRect(MID - 12, y - 3, 24, 34);
      ctx.fillStyle = 'rgba(218,252,255,0.96)';
      ctx.fillRect(MID - 2.5, y, 5, 28);
    }
    // Glowing cat-eye LED reflector studs lining both inner lane dividers (every 2m!)
    for (const laneOff of [-2.4 * PX, 2.4 * PX]) {
      const sx = MID + laneOff;
      for (let y = 16; y < H; y += 64) {
        const studCol = laneOff < 0 ? '255,212,110' : '110,248,255';
        soft(ctx, sx, y, 13, studCol, 0.72);
        ctx.fillStyle = 'rgba(255,252,240,0.98)';
        ctx.fillRect(sx - 3, y - 4, 6, 8);
      }
    }
    // Crisp high-contrast dual-layer glowing neon curb strips (magenta left, cyan right)
    for (const side of [-1, 1]) {
      const ex = MID + side * (EDGE - 0.32 * PX);
      const col = side < 0 ? '255,90,210' : '78,242,255';
      const eg = ctx.createLinearGradient(ex - 18, 0, ex + 18, 0);
      eg.addColorStop(0, `rgba(${col},0)`);
      eg.addColorStop(0.5, `rgba(${col},0.94)`);
      eg.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = eg;
      ctx.fillRect(ex - 18, 0, 36, H);
      // White-hot neon tube core
      ctx.fillStyle = 'rgba(246,252,255,0.92)';
      ctx.fillRect(ex - 2, 0, 4, H);
    }
    speckle(ctx, random, 520, '24,30,58', 0.22, 1.4);
    speckle(ctx, random, 360, '182,242,255', 0.28, 1.3);
  },
  // 极光雪原：远东压实冻雪道——冰蓝压痕、风蚀雪脊与自然漫入路肩的积雪
  ice: (ctx, random) => {
    ctx.fillStyle = 'rgba(220,238,252,0.58)';
    ctx.fillRect(0, 0, W, H);
    // Wind-carved snow sastrugi ripples
    for (let i = 0; i < 42; i += 1) {
      soft(
        ctx,
        random() * W,
        random() * H,
        (0.55 + random() * 1.35) * PX,
        random() < 0.6 ? '242,250,255' : '158,194,228',
        0.28 + random() * 0.22,
      );
    }
    // Organic compacted winter ruts (slightly undulating like real Siberian snow tracks)
    for (const lane of LANES) {
      for (const off of [-0.66, 0.66]) {
        const cx = lane + off * PX;
        for (let y = 0; y < H; y += 8) {
          const wave = Math.sin((y / H) * Math.PI * 2) * 3.5;
          const g = ctx.createLinearGradient(cx + wave - 12, 0, cx + wave + 12, 0);
          g.addColorStop(0, 'rgba(84,126,168,0)');
          g.addColorStop(0.5, 'rgba(84,126,168,0.28)');
          g.addColorStop(1, 'rgba(84,126,168,0)');
          ctx.fillStyle = g;
          ctx.fillRect(cx + wave - 12, y, 24, 9);
        }
      }
      // Raised crisp snow crown between ruts
      const ridge = ctx.createLinearGradient(lane - 13, 0, lane + 13, 0);
      ridge.addColorStop(0, 'rgba(255,255,255,0)');
      ridge.addColorStop(0.5, 'rgba(255,255,255,0.34)');
      ridge.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = ridge;
      ctx.fillRect(lane - 13, 0, 26, H);
    }
    // Subtle ice frost cracks
    for (let i = 0; i < 6; i += 1) {
      crack(ctx, random, random() * W, random() * H, 6, 'rgba(255,255,255,0.52)', 1.0);
    }
    // Deep fluffy snowdrifts softly blurring road shoulders into surrounding snowfield
    for (const side of [-1, 1]) {
      for (let i = 0; i < 28; i += 1) {
        soft(
          ctx,
          MID + side * (EDGE - random() * random() * 1.75 * PX),
          random() * H,
          (0.55 + random() * 0.95) * PX,
          '246,252,255',
          0.74,
        );
      }
    }
    speckle(ctx, random, 420, '132,164,198', 0.2, 1.3);
    speckle(ctx, random, 340, '255,255,255', 0.36, 1.3);
  },
  // 雪山黎明：俄罗斯远东冬季压实雪路（зимник）——厚雪漫过路肩、中间微拱雪脊、车轮压实的微冰蓝雪辙与零星冻土碎砾
  snow: (ctx, random) => {
    ctx.fillStyle = 'rgba(246,250,255,0.78)';
    ctx.fillRect(0, 0, W, H);
    // Soft wind-blown snowdrifts across the packed surface
    for (let i = 0; i < 48; i += 1) {
      soft(
        ctx,
        random() * W,
        random() * H,
        (0.45 + random() * 1.15) * PX,
        random() < 0.65 ? '255,255,255' : '196,214,238',
        0.3 + random() * 0.24,
      );
    }
    // Diagonal wind-blown snow grain streaks
    for (let y = 0; y < H; y += 16) {
      const g = ctx.createLinearGradient(0, y, W * 0.35, y + 14);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.18)');
      g.addColorStop(1, 'rgba(182,202,228,0.1)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, W, 14);
    }
    // Natural Far-East compacted wheel ruts (soft glacial blue indentation + faint crushed grit)
    for (const lane of LANES) {
      for (const off of [-0.68, 0.68]) {
        const cx = lane + off * PX;
        for (let y = 0; y < H; y += 8) {
          const wave = Math.sin((y / H) * Math.PI * 2 + lane * 0.02) * 3.8;
          const g = ctx.createLinearGradient(cx + wave - 13, 0, cx + wave + 13, 0);
          g.addColorStop(0, 'rgba(128,150,186,0)');
          g.addColorStop(0.45, 'rgba(128,150,186,0.34)');
          g.addColorStop(0.65, 'rgba(112,132,164,0.22)');
          g.addColorStop(1, 'rgba(128,150,186,0)');
          ctx.fillStyle = g;
          ctx.fillRect(cx + wave - 13, y, 26, 9);
        }
        // Sparse frozen grit/sand specks pressed into the compacted rut bottom
        for (let k = 0; k < 28; k += 1) {
          const gx = cx + (random() - 0.5) * 14;
          const gy = random() * H;
          dot(ctx, gx, gy, 0.9 + random() * 1.1, 'rgba(104,96,92,0.22)');
        }
      }
      // Fluffy raised snow hump down the center between tire tracks
      const ridge = ctx.createLinearGradient(lane - 15, 0, lane + 15, 0);
      ridge.addColorStop(0, 'rgba(255,255,255,0)');
      ridge.addColorStop(0.5, 'rgba(255,255,255,0.42)');
      ridge.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = ridge;
      ctx.fillRect(lane - 15, 0, 30, H);
    }
    // Thick soft snowbanks encroaching unevenly from both sides so there is no artificial road curb
    for (const side of [-1, 1]) {
      for (let i = 0; i < 32; i += 1) {
        soft(
          ctx,
          MID + side * (EDGE - random() * random() * 1.95 * PX),
          random() * H,
          (0.55 + random() * 1.0) * PX,
          '255,255,255',
          0.84,
        );
      }
    }
    speckle(ctx, random, 520, '172,194,224', 0.24, 1.4);
    speckle(ctx, random, 440, '255,255,255', 0.45, 1.5);
  },
  // 气球之丘：圆圆的鹅卵石
  cobble: (ctx, random) => {
    const blocks: Array<[number, number, number, number]> = [];
    const c = 0.42 * PX;
    for (let y = 0; y < H; y += c) {
      const shift = random() * c;
      for (let x = shift; x < W + shift; x += c * (0.85 + random() * 0.3))
        blocks.push([
          (x % W) + 1.5,
          y + 1.5 + (random() - 0.5) * 1.5,
          c * (0.8 + random() * 0.2),
          c - 3,
        ]);
    }
    stones(ctx, random, blocks, 'rgba(40,36,44,0.42)', 5, 0.2);
  },
  // 高山峡谷：大小不一的石板路
  flagstone: (ctx, random) => {
    const blocks: Array<[number, number, number, number]> = [];
    const rowsH = [1.1, 1.4, 0.9, 1.6, 1.2, 1.8];
    let y = 0;
    let k = 0;
    while (y < H) {
      const h = Math.min(rowsH[k % rowsH.length] * PX, H - y);
      for (const block of rows(random, h, 1 * PX, 2.6 * PX, 3))
        if (block[1] === 1.5) blocks.push([block[0], y + 1.5, block[2], h - 3]);
      y += h;
      k += 1;
    }
    stones(ctx, random, blocks, 'rgba(36,34,30,0.42)', 6, 0.2);
    speckle(ctx, random, 500, '0,0,0', 0.15, 2);
  },
  // 溪谷：自然河卵石与温润沙土小径
  gravel: (ctx, random) => {
    for (let i = 0; i < 34; i += 1) {
      soft(
        ctx,
        random() * W,
        random() * H,
        (0.5 + random() * 1.0) * PX,
        random() < 0.5 ? '234,218,192' : '98,84,66',
        0.14 + random() * 0.12,
      );
    }
    for (const lane of LANES) {
      for (const off of [-0.6, 0.6]) {
        const x = lane + off * PX;
        const g = ctx.createLinearGradient(x - 9, 0, x + 9, 0);
        g.addColorStop(0, 'rgba(72,62,48,0)');
        g.addColorStop(0.5, 'rgba(72,62,48,0.2)');
        g.addColorStop(1, 'rgba(72,62,48,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - 9, 0, 18, H);
      }
    }
    for (let i = 0; i < 1600; i += 1) {
      const r = 0.7 + random() * 1.4;
      dot(
        ctx,
        random() * W,
        random() * H,
        r,
        random() < 0.5
          ? `rgba(244,234,214,${(0.12 + random() * 0.18).toFixed(3)})`
          : `rgba(82,72,58,${(0.12 + random() * 0.18).toFixed(3)})`,
      );
    }
  },
  // 水晶洞穴木栈桥：横向暗褐实木栈板 + 居中嵌铺不规则自然踏脚石板（对照参考图）
  crystal: (ctx, random) => {
    // 1. Horizontal weathered dark timber bridge planks running across the deck
    const plankH = 0.42 * PX;
    const planks: Array<[number, number, number, number]> = [];
    for (let y = 0; y < H; y += plankH) {
      const joint = (0.18 + random() * 0.64) * W;
      planks.push([1.5, y + 1.5, joint - 3, plankH - 3]);
      planks.push([joint + 1.5, y + 1.5, W - joint - 3, plankH - 3]);
    }
    stones(ctx, random, planks, 'rgba(26,16,10,0.68)', 1.5, 0.22);

    // Subtle horizontal wood grain streaks & side-edge timber runners
    for (let i = 0; i < 64; i += 1) {
      const y = random() * H;
      ctx.fillStyle = random() < 0.5 ? 'rgba(34,20,12,0.16)' : 'rgba(176,138,98,0.12)';
      ctx.fillRect(0, y, W, 1 + random() * 1.4);
    }
    for (const side of [-1, 1]) {
      const bx = MID + side * (EDGE - 0.55 * PX);
      ctx.fillStyle = 'rgba(42,26,16,0.44)';
      ctx.fillRect(bx - 8, 0, 16, H);
    }

    // 2. Irregular warm slate-sandstone stepping stones inlaid along the center aisle
    const stoneRows = 6;
    const stepY = H / stoneRows;
    for (let r = 0; r < stoneRows; r += 1) {
      const cy = (r + 0.5) * stepY + (random() - 0.5) * 8;
      const count = r % 2 === 0 ? 2 : 3;
      for (let c = 0; c < count; c += 1) {
        const span = 2.9 * PX;
        const cx = MID + ((c / (count - 1)) * 2 - 1) * span * 0.58 + (random() - 0.5) * 14;
        const sw = (0.78 + random() * 0.55) * PX;
        const sh = (0.48 + random() * 0.32) * PX;
        const tone = Math.floor(118 + random() * 38);
        const warmR = Math.min(255, tone + 16);
        const warmG = Math.min(255, tone + 10);
        const warmB = Math.max(0, tone - 2);
        wrapped((dx, dy) => {
          ctx.fillStyle = 'rgba(24,18,14,0.52)';
          ctx.beginPath();
          ctx.roundRect(cx + dx - sw / 2 - 2, cy + dy - sh / 2 - 2, sw + 4, sh + 4, 6);
          ctx.fill();
          ctx.fillStyle = `rgba(${warmR},${warmG},${warmB},0.88)`;
          ctx.beginPath();
          ctx.roundRect(cx + dx - sw / 2, cy + dy - sh / 2, sw, sh, 5);
          ctx.fill();
          ctx.fillStyle = 'rgba(246,232,210,0.16)';
          ctx.beginPath();
          ctx.roundRect(cx + dx - sw / 2 + 3, cy + dy - sh / 2 + 2, sw - 6, sh * 0.42, 3);
          ctx.fill();
        });
      }
    }
    speckle(ctx, random, 480, '30,20,14', 0.16, 1.5);
  },
  // 云海断桥：一块块大石板，缝里长了点青苔，靠桥边多
  slab: (ctx, random) => {
    stones(
      ctx,
      random,
      rows(random, 1.5 * PX, 2 * PX, 3.2 * PX, 4),
      'rgba(40,40,36,0.45)',
      3,
      0.18,
    );
    for (let i = 0; i < 40; i += 1) {
      const side = random() < 0.5 ? -1 : 1;
      soft(
        ctx,
        MID + side * (EDGE - random() * random() * 3 * PX),
        random() * H,
        (0.15 + random() * 0.35) * PX,
        '96,150,80',
        0.55,
      );
    }
    speckle(ctx, random, 500, '0,0,0', 0.14, 2);
  },
};

const cache = new Map<Pave, THREE.CanvasTexture>();

export function paveTexture(kind: Pave): THREE.CanvasTexture {
  let texture = cache.get(kind);
  if (texture) return texture;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) PAINTERS[kind](ctx, mulberry32(kind.length * 131 + kind.charCodeAt(0) * 7));
  texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  cache.set(kind, texture);
  return texture;
}

// 路面材质：普通受光材质，在着色器里按每个顶点带的 pave（是不是路面，0 或 1）把贴图盖上去，路肩和地面不盖
export function paveMaterial(kind: Pave): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const map = paveTexture(kind);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPave = { value: map };
    shader.vertexShader =
      'attribute float pave;\nattribute vec2 paveUv;\nvarying float vPave;\nvarying vec2 vPaveUv;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n  vPave = pave;\n  vPaveUv = paveUv;',
      );
    shader.fragmentShader =
      'uniform sampler2D uPave;\nvarying float vPave;\nvarying vec2 vPaveUv;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n  vec4 paveTint = texture2D(uPave, vPaveUv);\n  diffuseColor.rgb = mix(diffuseColor.rgb, paveTint.rgb, paveTint.a * vPave);',
      );
  };
  material.customProgramCacheKey = () => 'pelican-pave';
  return material;
}
