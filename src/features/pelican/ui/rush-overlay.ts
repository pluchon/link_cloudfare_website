const RUSH_LOOK = {
  dash: {
    count: 26,
    length: 0.12,
    width: 1.0,
    color: '255,255,255',
    alpha: 0.38,
    edge: '',
    edgeAlpha: 0,
  },
  turbo: {
    count: 54,
    length: 0.2,
    width: 1.4,
    color: '255,214,170',
    alpha: 0.52,
    edge: '255,110,40',
    edgeAlpha: 0.26,
  },
  overdrive: {
    count: 74,
    length: 0.26,
    width: 1.65,
    color: '255,176,120',
    alpha: 0.6,
    edge: '255,68,36',
    edgeAlpha: 0.34,
  },
  super: {
    count: 90,
    length: 0.3,
    width: 1.8,
    color: '200,248,255',
    alpha: 0.64,
    edge: '70,210,255',
    edgeAlpha: 0.36,
  },
} as const;

interface RushStreak {
  angle: number;
  r: number;
  speed: number;
}

export class RushOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly streaks: RushStreak[];
  private width = 1;
  private height = 1;
  private level = 0;
  private mode: 'dash' | 'turbo' | 'overdrive' | 'super' = 'dash';
  private flash = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.streaks = Array.from({ length: 90 }, (_, i) => ({
      angle: ((i * 137.5) % 360) * (Math.PI / 180),
      r: 0.3 + ((i * 29) % 90) / 100,
      speed: 0.65 + ((i * 17) % 10) * 0.08,
    }));
  }

  resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.width = Math.max(1, Math.round(width * dpr));
    this.height = Math.max(1, Math.round(height * dpr));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
  }

  triggerFlash(): void {
    this.flash = 1;
  }

  draw(
    dt: number,
    activeMode: '' | 'dash' | 'turbo' | 'overdrive' | 'super',
    speed: number,
    still: boolean,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    if (activeMode) this.mode = activeMode;
    this.level += ((activeMode ? 1 : 0) - this.level) * Math.min(1, dt * (activeMode ? 6 : 4));
    this.flash = Math.max(0, this.flash - dt * 3.2);

    ctx.clearRect(0, 0, this.width, this.height);
    if (this.level < 0.01 && this.flash <= 0) return;

    const look = RUSH_LOOK[this.mode];
    const cx = this.width * 0.5;
    const cy = this.height * 0.42;
    const reach = Math.hypot(this.width, this.height) * 0.5;

    if (look.edge) {
      const glow = ctx.createRadialGradient(cx, cy, reach * 0.45, cx, cy, reach * 1.05);
      glow.addColorStop(0, `rgba(${look.edge},0)`);
      glow.addColorStop(1, `rgba(${look.edge},${(look.edgeAlpha * this.level).toFixed(3)})`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(220,250,255,${(this.flash * 0.36).toFixed(3)})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    if (still || this.level < 0.01) return;

    const pace = 0.55 + speed / 30;
    const dprScale = this.width / Math.max(1, this.canvas.clientWidth);
    ctx.lineCap = 'round';
    ctx.lineWidth = look.width * dprScale;
    ctx.strokeStyle = `rgb(${look.color})`;

    for (let i = 0; i < look.count; i += 1) {
      const streak = this.streaks[i];
      if (!streak) continue;
      streak.r += dt * streak.speed * pace * (0.4 + streak.r);
      if (streak.r > 1.25) {
        streak.r = 0.3 + Math.random() * 0.15;
        streak.angle = Math.random() * Math.PI * 2;
      }
      const fade = Math.min(1, Math.max(0, (streak.r - 0.38) / 0.3));
      if (fade <= 0) continue;
      const dx = Math.cos(streak.angle);
      const dy = Math.sin(streak.angle);
      const from = streak.r * reach;
      const to = from + look.length * reach * (0.6 + streak.speed * 0.4);
      ctx.globalAlpha = look.alpha * fade * this.level;
      ctx.beginPath();
      ctx.moveTo(cx + dx * from, cy + dy * from);
      ctx.lineTo(cx + dx * to, cy + dy * to);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
