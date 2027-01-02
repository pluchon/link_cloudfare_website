// Sample only consecutive frames. Two good windows are required to recover.
export class RenderScale {
  private count = 0;
  private elapsed = 0;
  private stable = 0;
  private phase = '';
  reset() {
    this.count = 0;
    this.elapsed = 0;
    this.stable = 0;
  }
  sample(
    phase: string,
    ms: number,
    current: number,
    min: number,
    max: number,
    moving = false,
  ): number | null {
    if (phase !== this.phase) {
      this.phase = phase;
      this.reset();
    }
    if (ms <= 0 || ms > 150 || !Number.isFinite(ms)) {
      this.reset();
      return null;
    }
    this.elapsed += ms;
    if (++this.count < 30) return null;
    const avg = this.elapsed / this.count;
    this.count = 0;
    this.elapsed = 0;
    this.stable = avg < 18.5 && !moving ? this.stable + 1 : 0;
    const delta = avg > (moving ? 32 : 24) ? -0.12 : this.stable >= 2 ? 0.08 : 0;
    if (!delta) return null;
    this.stable = 0;
    // A high-resolution viewport can push the pixel cap below the usual DPR floor.
    const floor = Math.min(min, max * 0.8);
    const next = Math.min(max, Math.max(floor, current + delta));
    return Math.abs(current - next) > 0.001 ? next : null;
  }
}
