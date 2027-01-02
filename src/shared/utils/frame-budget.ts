// Bound both total fragments and texture dimensions for HiDPI and ultra-wide displays.
export function cappedDpr(width: number, height: number, requested: number, pixels: number) {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  return Math.min(requested, Math.sqrt(pixels / (w * h)), 4096 / Math.max(w, h));
}

// Never block the CPU waiting for a frame, or queue further draws behind a stalled one.
export class FrameFence {
  private pending: WebGLSync | null = null;
  private submitted = 0;
  private readonly gl: WebGL2RenderingContext;
  constructor(context: WebGLRenderingContext | WebGL2RenderingContext) {
    if (!('fenceSync' in context)) throw new Error('WebGL 2 required');
    this.gl = context;
  }
  submit(now: number) {
    this.pending = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.submitted = now;
    return this.pending !== null;
  }
  poll(now: number) {
    if (this.gl.isContextLost()) return 'failed';
    if (!this.pending) return 'ready';
    const status = this.gl.getSyncParameter(this.pending, this.gl.SYNC_STATUS);
    if (status === this.gl.SIGNALED) {
      this.clear();
      return 'ready';
    }
    return status === this.gl.UNSIGNALED && now - this.submitted < 1000 ? 'pending' : 'failed';
  }
  clear() {
    if (this.pending) this.gl.deleteSync(this.pending);
    this.pending = null;
  }
}
