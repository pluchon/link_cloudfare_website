import FRAGMENT from '../shaders/border.frag.glsl?raw';
import VERTEX from '../shaders/border.vert.glsl?raw';
/**
 * Native WebGL2 specular rim-light border adapted from Vue Bits `SpecularButton`.
 *
 * Runs automatically (zero mouse interaction) in a clockwise loop around any DOM card:
 * - Steady uniform speed along the top and bottom horizontal edges;
 * - Crisp, spring-damped acceleration ("顿挫感 + 阻尼感") around corners and left/right vertical edges.
 */

export interface SpecularBorderOptions {
  readonly radius?: number;
  readonly lineColor?: string;
  readonly baseColor?: string;
  readonly intensity?: number;
  readonly shineSize?: number;
  readonly shineFade?: number;
  readonly thickness?: number;
  readonly glow?: number;
  /** Base revolution speed (cycles/sec along top/bottom straights). */
  readonly baseSpeed?: number;
  /** Peak speed multiplier around corners & short vertical edges. */
  readonly cornerBoost?: number;
  /** Optional canvas padding in CSS px for outer specular glow. */
  readonly pad?: number;
}

const DEFAULT_PAD = 18;

const UNIFORMS = [
  'uCenter',
  'uHalf',
  'uRadius',
  'uPx',
  'uSpot',
  'uEntry',
  'uLineColor',
  'uBaseColor',
  'uIntensity',
  'uWindow',
  'uThickness',
  'uGlow',
] as const;

function wrap(value: number): number {
  return value - Math.floor(value);
}

function parseHexOrCssColor(value: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (m?.[1]) {
    const n = Number.parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (probe) {
    probe.fillStyle = '#ffffff';
    probe.fillStyle = value;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
    return [(r ?? 255) / 255, (g ?? 255) / 255, (b ?? 255) / 255];
  }
  return [1, 1, 1];
}

function rimPoint(
  position: number,
  halfX: number,
  halfY: number,
  r: number,
): readonly [number, number] {
  const innerX = Math.max(0, halfX - r);
  const innerY = Math.max(0, halfY - r);
  const arc = (Math.PI / 2) * r;
  const quarter = Math.max(0.0001, innerX + innerY + arc);
  let s = wrap(position) * 4 * quarter;
  let signX = 1;
  let signY = 1;
  if (s > 3 * quarter) {
    s = 4 * quarter - s;
    signY = -1;
  } else if (s > 2 * quarter) {
    s -= 2 * quarter;
    signX = -1;
    signY = -1;
  } else if (s > quarter) {
    s = 2 * quarter - s;
    signX = -1;
  }
  let x = innerX - (s - innerY - arc);
  let y = halfY;
  if (s <= innerY) {
    x = halfX;
    y = s;
  } else if (s <= innerY + arc) {
    const angle = (s - innerY) / Math.max(r, 0.0001);
    x = innerX + Math.cos(angle) * r;
    y = innerY + Math.sin(angle) * r;
  }
  return [x * signX, y * signY];
}

/**
 * Compute normalized corner/side proximity in [0, 1]:
 * - `0` on the top and bottom horizontal straightaways (steady uniform speed);
 * - rises sharply to `1` across the rounded corners and left/right vertical sides (snappy acceleration).
 */
function sideCornerFactor(position: number, halfX: number, halfY: number, r: number): number {
  const innerX = Math.max(0, halfX - r);
  const innerY = Math.max(0, halfY - r);
  const arc = (Math.PI / 2) * r;
  const quarter = Math.max(0.0001, innerX + innerY + arc);
  const s = wrap(position) * 4 * quarter;
  const q = Math.floor(s / quarter);
  const local = s - q * quarter;
  // Fold symmetrically into [0, quarter] where 0 = left/right midpoint and quarter = top/bottom midpoint
  const fromSide = q % 2 === 0 ? local : quarter - local;
  const cornerEnd = innerY + arc + Math.min(innerX * 0.14, 14);
  if (fromSide <= innerY + arc * 0.65) return 1;
  if (fromSide >= cornerEnd) return 0;
  const u =
    (fromSide - (innerY + arc * 0.65)) / Math.max(0.0001, cornerEnd - (innerY + arc * 0.65));
  const smooth = u * u * (3 - 2 * u);
  return 1 - smooth;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function linkProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, 'aPosition');
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

/**
 * Attach an auto-animated WebGL2 specular rim-light canvas around `host`.
 * Returns a cleanup function that stops RAF and releases all WebGL2 resources.
 */
export function attachSpecularBorder(
  host: HTMLElement,
  options: SpecularBorderOptions = {},
): () => void {
  const pad = options.pad ?? DEFAULT_PAD;
  const radius = Math.max(0, options.radius ?? 4);
  const lineRgb = parseHexOrCssColor(options.lineColor ?? '#ff8a52');
  const baseRgb = parseHexOrCssColor(options.baseColor ?? '#c6462f');
  const intensity = Math.max(0, options.intensity ?? 1.05);
  const shineSize = Math.max(0, options.shineSize ?? 11);
  const shineFade = Math.max(0, options.shineFade ?? 36);
  const thickness = Math.max(0, options.thickness ?? 1.45);
  const glow = Math.max(0, options.glow ?? 1.0);
  const baseSpeed = Math.max(0.05, options.baseSpeed ?? 0.24);
  const cornerBoost = Math.max(1, options.cornerBoost ?? 3.1);

  const canvas = document.createElement('canvas');
  canvas.className = 'pelican__specular';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'absolute';
  canvas.style.inset = `${-pad}px`;
  canvas.style.width = `calc(100% + ${pad * 2}px)`;
  canvas.style.height = `calc(100% + ${pad * 2}px)`;
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '0';
  host.prepend(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) {
    canvas.remove();
    return () => {};
  }

  const program = linkProgram(gl);
  if (!program) {
    canvas.remove();
    return () => {};
  }

  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of UNIFORMS) {
    uniforms[name] = gl.getUniformLocation(program, name);
  }

  const buffer = gl.createBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const view = { width: 1, height: 1, ratio: 1 };
  // Start near the top-left of the top edge, sweeping clockwise (decreasing `spot` in +Y-up shader space!)
  let spot = 0.34;
  let currentSpeed = baseSpeed;
  let rafId = 0;
  let lastMs = 0;
  let disposed = false;

  const draw = (): void => {
    const { width, height } = view;
    const scaleX = canvas.width / (width + pad * 2);
    const scaleY = canvas.height / (height + pad * 2);
    const clampedR = Math.min(radius, width * 0.5, height * 0.5);
    const [rimX, rimY] = rimPoint(spot, width * 0.5, height * 0.5, clampedR);
    const rimDist = Math.hypot(rimX, rimY);
    const pull = 1 - Math.min(0.35 * (height * 0.5), rimDist) / Math.max(rimDist, 0.0001);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniform2f(uniforms.uCenter, (pad + width * 0.5) * scaleX, (pad + height * 0.5) * scaleY);
    gl.uniform2f(uniforms.uHalf, width * 0.5 * scaleX, height * 0.5 * scaleY);
    gl.uniform1f(uniforms.uRadius, clampedR * scaleX);
    gl.uniform1f(uniforms.uPx, view.ratio);
    gl.uniform1f(uniforms.uSpot, spot);
    gl.uniform2f(uniforms.uEntry, rimX * pull * scaleX, rimY * pull * scaleY);
    gl.uniform3fv(uniforms.uLineColor, lineRgb);
    gl.uniform3fv(uniforms.uBaseColor, baseRgb);
    gl.uniform1f(uniforms.uIntensity, intensity);
    gl.uniform2f(uniforms.uWindow, shineSize / 360, shineFade / 360 + 0.0001);
    gl.uniform1f(uniforms.uThickness, thickness);
    gl.uniform1f(uniforms.uGlow, glow);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  };

  const measure = (): void => {
    view.width = Math.max(1, host.offsetWidth);
    view.height = Math.max(1, host.offsetHeight);
    view.ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.round((view.width + pad * 2) * view.ratio));
    canvas.height = Math.max(1, Math.round((view.height + pad * 2) * view.ratio));
    draw();
  };

  const frame = (nowMs: number): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);
    const dt = lastMs > 0 ? Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000)) : 1 / 60;
    lastMs = nowMs;

    const clampedR = Math.min(radius, view.width * 0.5, view.height * 0.5);
    const corner = sideCornerFactor(spot, view.width * 0.5, view.height * 0.5, clampedR);
    const paceScale = reducedMotion ? 0.45 : 1;
    // Uniform speed on top/bottom edges; snappy whip boost around corners & short left/right edges!
    const targetSpeed = baseSpeed * paceScale * (1 + (cornerBoost - 1) * corner * corner);
    // Asymmetric damping: quick kick entering a corner, silky damped settle back onto top/bottom edge!
    const dampRate = targetSpeed > currentSpeed ? 14 : 5.2;
    currentSpeed += (targetSpeed - currentSpeed) * (1 - Math.exp(-dt * dampRate));

    // Clockwise sweep = DECREASING `spot` in WebGL +Y-up shader space
    spot = wrap(spot - currentSpeed * dt);
    draw();
  };

  const resizeObserver = new ResizeObserver(measure);
  resizeObserver.observe(host);
  measure();
  rafId = requestAnimationFrame(frame);

  return () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    canvas.remove();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
