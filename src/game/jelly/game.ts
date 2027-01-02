import { requireElement } from '@shared/utils/dom';
import { createDealer } from './dealer';
import {
  type Blob,
  type Bounds,
  condenseDewBlob,
  containsPoint,
  createWorld,
  hopInTray,
  launchIntoWell,
  makeBlob,
  radiusOf,
  setVelocity,
  step,
  topOf,
  translate,
  updateFrame,
} from './physics';
import { createRenderer, type Popup, type Ripple } from './renderer';
import {
  computeLaunchPlan,
  DANGER_GRACE,
  DANGER_LIMIT,
  DANGER_SLACK,
  DANGER_Y,
  DEW_CONDENSE_VALUE,
  DEW_VALUE,
  LADDER,
  type LaunchPlan,
  levelOf,
  MAX_W,
  MIN_W,
  scoreWellMerge,
  TRAY_BOTTOM,
  TRAY_CAP,
  TRAY_TOP,
  WELL_BOTTOM,
  WELL_H,
  WELL_TOP,
} from './rules';
import { createDing } from './sound';
import {
  commitStore,
  formatTime,
  loadStore,
  RESUME_WINDOW,
  recordRound,
  type Saved,
  writeStore,
} from './storage';

export { formatTime };

const REFILL_GAP = 0.32;
const ENTER_SPEED = 520;
const STEP = 1 / 120;
const MAX_STEPS = 8;

const CHAIN_GAP = 0.65;
const CHAIN_SLOW = 0.16;
const LEVEL_SLOW = 0.03;
const MIN_SPEED = 0.32;
const SPEED_RECOVER = 1.25;

export function mountJelly(root: HTMLElement): () => void {
  const board = requireElement(root, '.jelly__board');
  const canvas = requireElement<HTMLCanvasElement>(board, '[data-canvas]');
  const renderer = createRenderer(canvas);
  const $ = <T extends HTMLElement>(sel: string) => requireElement<T>(root, sel);
  const scoreEl = $('[data-score]');
  const bestEl = $('[data-best]');
  const timeEl = $('[data-time]');
  const tileEl = $('[data-tile]');
  const pauseBtn = $<HTMLButtonElement>('[data-pause]');
  const muteBtn = $<HTMLButtonElement>('[data-mute]');
  const restartBtn = $<HTMLButtonElement>('[data-restart]');
  const clearBtn = $<HTMLButtonElement>('[data-clear-records]');
  const setIconLabel = (btn: HTMLButtonElement, text: string) => {
    btn.setAttribute('aria-label', text);
    btn.title = text;
  };
  const overlay = $('[data-overlay]');
  const overlayTitle = $('[data-overlay-title]');
  const overlayText = $('[data-overlay-text]');
  const overlayBtn = $<HTMLButtonElement>('[data-overlay-btn]');
  const recordsEl = $('[data-records]');
  const recordsBox = $('[data-records-box]');
  const recordsEmpty = $('[data-records-empty]');
  const recordsTable = $('[data-records-table]');
  const confirmBox = $<HTMLDialogElement>('[data-confirm]');
  const confirmText = $('[data-confirm-text]');
  const confirmOk = $<HTMLButtonElement>('[data-confirm-ok]');
  const narrow = window.matchMedia('(max-width: 48rem)');
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ladderEl = root.querySelector<HTMLElement>('[data-ladder]');

  const store = loadStore();
  const ding = createDing();
  ding.setMuted(store.muted);
  let dealer = createDealer();

  let W = MIN_W;
  const bounds: Bounds = {
    trayL: 10,
    trayR: W - 10,
    trayTop: TRAY_TOP,
    trayBottom: TRAY_BOTTOM,
    wellL: 10,
    wellR: W - 10,
    wellTop: WELL_TOP,
    wellBottom: WELL_BOTTOM,
  };
  let traySize = 3;

  function setWidth(w: number) {
    W = w;
    bounds.trayR = bounds.wellR = W - 10;
    traySize = W >= 500 ? 4 : 3;
  }

  function boardBox(): { width: number; height: number } {
    const cs = getComputedStyle(board);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    return { width: board.clientWidth - padX, height: board.clientHeight - padY };
  }

  function fitWidth(box = boardBox()): number {
    if (box.width <= 0 || box.height <= 0) return MIN_W;
    return Math.round(Math.min(MAX_W, Math.max(MIN_W, (WELL_H * box.width) / box.height)));
  }

  let score = 0;
  let time = 0;
  let tile = 2;
  let reached = false;
  let started = false;
  let paused = false;
  let over = false;
  let dangerT = 0;
  let refillDue = true;
  let refillT = 0;
  // 托盘保底双选：每回合允许在托盘合剩 1 颗时自动免费补 1 颗，既有选择权又不能无限赖在托盘刷牌
  let trayRescueLeft = 1;
  // 高蓄力借壁合成或 3+ 连锁后，下一颗补入托盘的果冻升级为无状态凝露水滴
  let dewPending = false;
  let popups: Popup[] = [];
  let ripples: Ripple[] = [];
  let toastT = 0;
  let saveT = 0;
  let dirty = false;
  let grabbed: Blob | null = null;
  let holdT = 0;
  let launchPlan: LaunchPlan | null = null;
  let simT = 0;
  let lastMerge = -Infinity;
  let chain = 0;
  let speed = 1;

  function hasDewOnBoard(): boolean {
    return world.blobs.some((b) => b.value === DEW_VALUE);
  }

  function pushRipple(x: number, y: number, r: number, color: string, strong: boolean) {
    if (world.reducedMotion) return;
    ripples.push({
      x,
      y,
      r0: r * 0.82,
      r1: r * (strong ? 2.25 : 1.55),
      t: 0,
      dur: strong ? 0.48 : 0.34,
      color,
      double: strong,
    });
  }

  const world = createWorld(bounds, {
    canMerge: (a) => a.zone === 'well' || a.value * 2 <= TRAY_CAP,
    onWallBounce: (blob) => {
      ding.bounce(blob.bounces, blob.level);
    },
    onDewCondense: (blob) => {
      condenseDewBlob(blob, DEW_CONDENSE_VALUE);
      pushRipple(blob.cx, blob.cy, blob.targetR, renderer.pinkColor(), false);
      dirty = true;
    },
    onMerge: (merged, [a, b], meta) => {
      if (a === grabbed || b === grabbed) {
        grabbed = null;
        launchPlan = null;
        canvas.style.cursor = '';
      }
      tile = Math.max(tile, merged.value);

      if (merged.zone === 'tray') {
        // 托盘定位为备菜蓄力盘：托盘内合成不刷分；仅在玩家主动操作后响轻音
        if (started || a.hop > 0 || b.hop > 0) {
          ding.play(1, 0, false);
        }
        pushRipple(merged.cx, merged.cy, merged.targetR, renderer.colorOf(merged.level), false);
        if (started) dirty = true;
        return;
      }

      dirty = true;
      chain = simT - lastMerge < CHAIN_GAP ? chain + 1 : 1;
      lastMerge = simT;
      if (chain >= 2 && !world.reducedMotion) {
        const slow = 1 - CHAIN_SLOW * (chain - 1) - LEVEL_SLOW * Math.max(0, merged.level - 6);
        speed = Math.min(speed, Math.max(MIN_SPEED, slow));
      }

      const gained = scoreWellMerge(merged.value, meta.bounces);
      if (started) score += gained;
      ding.play(speed, meta.bounces, meta.dewUsed);

      const isStrong = meta.bounces > 0 || meta.highImpact || chain >= 2;
      pushRipple(
        merged.cx,
        merged.cy,
        merged.targetR,
        meta.bounces > 0 ? renderer.accentColor() : renderer.colorOf(merged.level),
        isStrong,
      );

      // 画布内只保留极简数字加分，不附加中文词缀
      if (started) {
        popups.push({
          text: `+${gained}`,
          x: merged.cx,
          y: merged.cy - merged.targetR * 0.4,
          t: 0,
          color: meta.bounces > 0 ? renderer.accentColor() : renderer.colorOf(merged.level),
        });
      }

      // 高蓄力借壁合成或 3+ 连锁：静默奖励下一颗托盘补牌化为无状态凝露水滴
      if (
        started &&
        !dewPending &&
        !hasDewOnBoard() &&
        ((meta.highImpact && meta.bounces >= 1) || chain >= 3)
      ) {
        dewPending = true;
      }

      if (merged.value >= 2048 && !reached) {
        reached = true;
        toastT = 2.4;
      }
    },
  });
  world.reducedMotion = reducedQuery.matches;

  const onMotionPrefChange = () => {
    world.reducedMotion = reducedQuery.matches;
    if (world.reducedMotion) {
      speed = 1;
      ripples = [];
    }
  };
  reducedQuery.addEventListener('change', onMotionPrefChange);

  let scale = 1;
  let dpr = 1;
  let ready = false;

  function drawScene() {
    const alpha = running && !paused && !over ? Math.min(1, acc / STEP) : 1;
    renderer.draw({
      world,
      width: W,
      scale,
      dpr,
      alpha,
      stepDt: STEP,
      dangerT,
      grabbed,
      launchPlan,
      popups,
      ripples,
      toastT,
      simT,
    });
  }

  const themeWatch = new MutationObserver(() => {
    renderer.readTheme();
    renderLadder();
    if (!running && ready) drawScene();
  });
  themeWatch.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-palette'],
  });

  function rescaleWidth(nextW: number) {
    if (nextW === W) return;
    const oldW = W;
    if (grabbed) release();
    setWidth(nextW);
    const spanOld = Math.max(1, oldW - 20);
    const spanNew = nextW - 20;
    for (const b of world.blobs) {
      if (b.entering > 0) {
        translate(b, nextW - oldW, 0);
      } else if (b.entering === 0) {
        const ratio = (b.cx - 10) / spanOld;
        const minX = 10 + b.targetR;
        const maxX = Math.max(minX, nextW - 10 - b.targetR);
        const targetCx = Math.min(maxX, Math.max(minX, 10 + ratio * spanNew));
        translate(b, targetCx - b.cx, 0);
      }
      updateFrame(b);
    }
  }

  function resize() {
    const box = boardBox();
    if (box.width <= 0 || box.height <= 0) return;
    const nextW = fitWidth(box);
    if (ready && nextW !== W) rescaleWidth(nextW);
    const cssW = Math.min(box.width, (box.height * W) / WELL_H);
    const cssH = (cssW * WELL_H) / W;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    scale = canvas.width / W;
    fitRecords();
    if (ready) drawScene();
  }
  const sizeWatch = new ResizeObserver(resize);
  sizeWatch.observe(board);
  const recordsWatch = new ResizeObserver(() => fitRecords());
  recordsWatch.observe(recordsBox);

  function spawnTray(value: number, side: number) {
    const r = radiusOf(levelOf(value));
    const x = side < 0 ? bounds.trayL - r - 2 : bounds.trayR + r + 2;
    const y = TRAY_BOTTOM - r - 1;
    const blob = makeBlob(value, x, y, 'tray');
    blob.entering = side;
    setVelocity(blob, -side * ENTER_SPEED, 0, STEP);
    world.blobs.push(blob);
  }

  function spawnNextTray() {
    if (dewPending && !hasDewOnBoard()) {
      dewPending = false;
      spawnTray(DEW_VALUE, dealer.side());
      return;
    }
    dewPending = false;
    spawnTray(dealer.value(tile), dealer.side());
  }

  function newGame() {
    world.blobs = [];
    world.grab = null;
    grabbed = null;
    launchPlan = null;
    holdT = 0;
    dealer = createDealer();
    ding.resetCombo();
    setWidth(fitWidth());
    score = 0;
    time = 0;
    simT = 0;
    lastMerge = -Infinity;
    chain = 0;
    speed = 1;
    tile = 2;
    reached = false;
    started = false;
    over = false;
    paused = false;
    setIconLabel(pauseBtn, '暂停');
    pauseBtn.setAttribute('aria-pressed', 'false');
    dangerT = 0;
    refillDue = true;
    refillT = 0;
    trayRescueLeft = 1;
    dewPending = false;
    popups = [];
    ripples = [];
    toastT = 0;
    store.save = null;
    commitStore(store);
    hideOverlay();
    resize();
    renderLadder();
    syncHud(true);
    start();
  }

  function restore(save: Saved) {
    const oldW = save.w || MIN_W;
    setWidth(fitWidth());
    dealer = createDealer(save.dealer);
    const sx = (W - 20) / Math.max(1, oldW - 20);
    score = save.score;
    time = save.time;
    tile = save.tile;
    reached = save.reached;
    dewPending = Boolean(save.dewPending);
    trayRescueLeft = save.trayRescueLeft ?? 1;
    started = true;
    for (const [value, x, y] of save.well) {
      const r = radiusOf(levelOf(value));
      const nx = Math.min(Math.max(10 + (x - 10) * sx, 10 + r), W - 10 - r);
      const blob = makeBlob(value, nx, y, 'well', r * 0.8);
      blob.age = DANGER_GRACE;
      world.blobs.push(blob);
    }
    const slots = Math.max(traySize, save.tray.length);
    save.tray.forEach((value, i) => {
      const x = bounds.trayL + ((i + 0.5) / slots) * (bounds.trayR - bounds.trayL);
      world.blobs.push(makeBlob(value, x, (TRAY_TOP + TRAY_BOTTOM) / 2, 'tray', 12));
    });
    refillDue = save.tray.length < Math.min(2, traySize);
  }

  function snapshot(): Saved {
    return {
      w: W,
      score,
      time,
      tile,
      reached,
      dewPending,
      trayRescueLeft,
      dealer: dealer.snapshot(),
      well: world.blobs
        .filter((b) => b.zone === 'well')
        .map((b) => [b.value, Math.round(b.cx), Math.round(Math.max(b.cy, DANGER_Y + b.targetR))]),
      tray: world.blobs.filter((b) => b.zone === 'tray').map((b) => b.value),
      at: Date.now(),
    };
  }

  function persist() {
    if (over || !started) return;
    store.save = snapshot();
    commitStore(store);
    dirty = false;
  }

  const playing = () => started && !over;

  function settle() {
    if (!playing()) return;
    over = true;
    world.grab = null;
    grabbed = null;
    launchPlan = null;
    recordRound(store, score, time, tile);
    renderRecords();
  }

  function gameOver() {
    over = true;
    world.grab = null;
    grabbed = null;
    launchPlan = null;
    speed = 1;
    recordRound(store, score, time, tile);
    renderRecords();
    syncHud(true);
    showOverlay('溢出啦', `得分 ${score} · 最大 ${tile} · 用时 ${formatTime(time)}`, '再来一局');
  }

  function syncGrabPlan() {
    if (!grabbed || !world.grab) {
      launchPlan = null;
      return;
    }
    launchPlan = computeLaunchPlan(
      grabbed.cx,
      grabbed.cy,
      grabbed.level,
      world.grab.tx,
      world.grab.ty,
      holdT,
    );
    world.grab.charge = launchPlan ? launchPlan.charge : 0;
    world.grab.tier = launchPlan ? launchPlan.tier : 'low';
  }

  function update(dt: number) {
    step(world, dt);
    simT += dt;

    let tray = 0;
    let trayMerging = 0;
    for (const b of world.blobs) {
      if (b.zone === 'tray') {
        tray++;
        if (b.state === 'merging') trayMerging++;
      }
    }

    // 托盘补牌：发射入井后补满整盘；若托盘内合成到只剩最后 1 颗，触发保底双选自动补入 1 颗
    if (refillDue || (!started && tray < traySize)) {
      refillT -= dt;
      if (tray >= traySize) refillDue = false;
      else if (refillT <= 0) {
        spawnNextTray();
        refillT = REFILL_GAP;
      }
    } else if (started && tray <= 1 && trayMerging === 0 && trayRescueLeft > 0) {
      refillT -= dt;
      if (refillT <= 0) {
        trayRescueLeft--;
        spawnNextTray();
        refillT = REFILL_GAP;
      }
    }

    let danger = false;
    for (const b of world.blobs) {
      if (b.zone !== 'well' || b === grabbed || b.age < DANGER_GRACE) continue;
      if (topOf(b) < DANGER_Y - DANGER_SLACK) {
        danger = true;
        break;
      }
    }
    dangerT = danger ? dangerT + dt : Math.max(0, dangerT - dt * 1.5);
    if (dangerT >= DANGER_LIMIT) gameOver();

    if (popups.length) {
      for (const p of popups) p.t += dt;
      popups = popups.filter((p) => p.t < 0.9);
    }
    if (ripples.length) {
      for (const rp of ripples) rp.t += dt;
      ripples = ripples.filter((rp) => rp.t < rp.dur);
    }
    if (toastT > 0) toastT -= dt;
  }

  const shown = { score: -1, best: -1, time: '', tile: -1 };
  function syncHud(force = false) {
    const best = Math.max(store.best, score);
    const t = formatTime(time);
    if (force || shown.score !== score) {
      shown.score = score;
      scoreEl.textContent = String(score);
    }
    if (force || shown.best !== best) {
      shown.best = best;
      bestEl.textContent = String(best);
    }
    if (force || shown.time !== t) timeEl.textContent = shown.time = t;
    if (force || shown.tile !== tile) {
      shown.tile = tile;
      tileEl.textContent = String(tile);
      renderLadder();
    }
  }

  function renderLadder() {
    if (!ladderEl) return;
    if (ladderEl.children.length !== LADDER.length) {
      ladderEl.replaceChildren(
        ...LADDER.map((value) => {
          const dot = document.createElement('li');
          dot.title = String(value);
          return dot;
        }),
      );
    }
    LADDER.forEach((value, i) => {
      const dot = ladderEl.children[i] as HTMLElement;
      dot.style.setProperty('--dot', renderer.colorOf(i + 1));
      dot.classList.toggle('is-on', value <= tile);
      dot.classList.toggle('is-top', value === tile);
    });
  }

  function cell(text: string) {
    const td = document.createElement('td');
    td.textContent = text;
    return td;
  }

  function renderRecords() {
    recordsEmpty.hidden = store.records.length > 0;
    recordsTable.hidden = store.records.length === 0;
    clearBtn.disabled = store.records.length === 0;
    recordsEl.replaceChildren(
      ...store.records.map((r, i) => {
        const tr = document.createElement('tr');
        tr.append(
          cell(String(i + 1)),
          cell(String(r.score)),
          cell(String(r.tile)),
          cell(formatTime(r.time)),
          cell(r.at.slice(5)),
        );
        return tr;
      }),
    );
    requestAnimationFrame(fitRecords);
  }

  function fitRecords() {
    const rows = Array.from(recordsEl.children) as HTMLElement[];
    for (const row of rows) row.hidden = false;
    if (narrow.matches) {
      rows.forEach((row, i) => {
        row.hidden = i >= 5;
      });
      return;
    }
    const bottom = recordsBox.getBoundingClientRect().bottom;
    for (const row of rows) {
      row.hidden = row.getBoundingClientRect().bottom > bottom + 0.5;
    }
  }

  function showOverlay(title: string, text: string, action: string) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayText.hidden = !text;
    overlayBtn.textContent = action;
    overlay.hidden = false;
  }

  function hideOverlay() {
    overlay.hidden = true;
  }

  let raf = 0;
  let running = false;
  let last = 0;
  let acc = 0;

  function frame(now: number) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (started && !over) time += dt;
    if (grabbed && world.grab) {
      holdT += dt;
      syncGrabPlan();
    }
    if (simT - lastMerge > CHAIN_GAP) speed = Math.min(1, speed + SPEED_RECOVER * dt);
    acc += dt * speed;
    let steps = 0;
    while (acc >= STEP && steps < MAX_STEPS && !over) {
      update(STEP);
      acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) acc = 0;
    if (grabbed && world.grab) syncGrabPlan();
    saveT += dt;
    if (dirty && saveT > 2) {
      saveT = 0;
      persist();
    }
    syncHud();
    drawScene();
    if (paused || over) {
      running = false;
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true;
    last = performance.now();
    acc = 0;
    raf = requestAnimationFrame(frame);
  }

  function release() {
    world.grab = null;
    if (grabbed) {
      grabbed.state = 'idle';
      grabbed.charge = 0;
    }
    grabbed = null;
    launchPlan = null;
    holdT = 0;
    canvas.style.cursor = '';
  }

  function setPaused(value: boolean) {
    if (over || paused === value) return;
    paused = value;
    setIconLabel(pauseBtn, value ? '继续' : '暂停');
    pauseBtn.setAttribute('aria-pressed', String(value));
    if (value) {
      release();
      persist();
      showOverlay('已暂停', '', '继续');
    } else {
      hideOverlay();
      start();
    }
  }

  function toWorld(e: PointerEvent): [number, number] {
    const rect = canvas.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) / rect.width) * W,
      ((e.clientY - rect.top) / rect.height) * WELL_H,
    ];
  }

  function pick(x: number, y: number): Blob | null {
    let best: Blob | null = null;
    let bestD = Infinity;
    for (const b of world.blobs) {
      if (b.zone !== 'tray' || b.state === 'merging' || b.entering) continue;
      if (containsPoint(b, x, y)) return b;
      const d = Math.hypot(b.cx - x, b.cy - y) - b.bound;
      if (d < 10 && d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  function onDown(e: PointerEvent) {
    ding.unlock();
    if (paused || over || grabbed) return;
    const [x, y] = toWorld(e);
    const blob = pick(x, y);
    if (!blob) return;
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // 指针已抬起时忽略捕获异常
    }
    grabbed = blob;
    holdT = 0;
    blob.state = 'held';
    ding.pick(blob.level);
    world.grab = { blob, ax: blob.cx, ay: blob.cy, tx: x, ty: y, charge: 0, tier: 'low' };
    syncGrabPlan();
    canvas.style.cursor = 'grabbing';
  }

  function onMove(e: PointerEvent) {
    const [x, y] = toWorld(e);
    if (!grabbed || !world.grab) {
      canvas.style.cursor = !paused && !over && pick(x, y) ? 'grab' : '';
      return;
    }
    world.grab.tx = x;
    world.grab.ty = y;
    syncGrabPlan();
  }

  function onUp() {
    if (!grabbed || !world.grab) return;
    const blob = grabbed;
    syncGrabPlan();
    const plan = launchPlan;
    grabbed = null;
    world.grab = null;
    launchPlan = null;
    holdT = 0;
    canvas.style.cursor = '';
    if (blob.state === 'merging') return;
    if (!plan) {
      blob.state = 'idle';
      blob.charge = 0;
      return;
    }
    blob.charge = plan.charge;
    ding.launch(plan.tier, plan.intoWell);
    if (!plan.intoWell) {
      hopInTray(blob, plan.vx, plan.vy, STEP);
      return;
    }
    launchIntoWell(blob, plan.vx, plan.vy, plan.tier, STEP);
    refillDue = true;
    refillT = REFILL_GAP;
    trayRescueLeft = 1;
    started = true;
    dirty = true;
  }

  function onVisibility() {
    if (document.visibilityState === 'hidden') {
      if (started) setPaused(true);
      persist();
    }
  }

  let answer: ((yes: boolean) => void) | null = null;
  function ask(text: string, ok: string): Promise<boolean> {
    if (answer) return Promise.resolve(false);
    const wasPaused = paused;
    setPaused(true);
    confirmText.textContent = text;
    confirmOk.textContent = ok;
    confirmBox.showModal();
    return new Promise((resolve) => {
      answer = (yes) => {
        answer = null;
        confirmBox.close();
        if (!yes && !wasPaused) setPaused(false);
        resolve(yes);
      };
    });
  }

  function onConfirmClick(e: MouseEvent) {
    if (!answer) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-confirm-ok]')) answer(true);
    else if (target.closest('[data-confirm-cancel]')) answer(false);
    else {
      const r = confirmBox.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        answer(false);
    }
  }

  function onConfirmCancel(e: Event) {
    e.preventDefault();
    answer?.(false);
  }

  async function onClearRecords() {
    const before = paused;
    if (!(await ask('删除本机所有成绩记录', '删除'))) return;
    store.records = [];
    store.best = 0;
    writeStore(store);
    renderRecords();
    syncHud(true);
    if (!before) setPaused(false);
  }

  async function onRestart() {
    if (!playing()) {
      newGame();
      return;
    }
    if (await ask('重新开始会结算这一局', '结算重开')) {
      settle();
      newGame();
    }
  }

  async function onLinkClick(e: MouseEvent) {
    if (
      !playing() ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    if (
      url.origin === location.origin &&
      url.pathname === location.pathname &&
      url.search === location.search
    )
      return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!(await ask('离开会结算这一局', '结算离开'))) return;
    settle();
    link.click();
  }

  function onMute() {
    store.muted = !store.muted;
    ding.setMuted(store.muted);
    commitStore(store);
    syncMute();
  }

  function syncMute() {
    setIconLabel(muteBtn, store.muted ? '静音' : '音效');
    muteBtn.setAttribute('aria-pressed', String(!store.muted));
  }

  function onOverlay() {
    if (over) newGame();
    else setPaused(false);
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  pauseBtn.addEventListener('click', () => setPaused(!paused));
  muteBtn.addEventListener('click', onMute);
  restartBtn.addEventListener('click', onRestart);
  clearBtn.addEventListener('click', onClearRecords);
  overlayBtn.addEventListener('click', onOverlay);
  confirmBox.addEventListener('click', onConfirmClick);
  confirmBox.addEventListener('cancel', onConfirmCancel);
  window.addEventListener('click', onLinkClick, true);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', persist);

  syncMute();
  const saved = store.save;
  const resumed = Boolean(saved && Date.now() - (saved.at ?? 0) < RESUME_WINDOW);
  if (saved && resumed) restore(saved);
  else {
    if (saved) recordRound(store, saved.score, saved.time, saved.tile, saved.at);
    setWidth(fitWidth());
  }
  renderRecords();
  renderLadder();
  syncHud(true);
  ready = true;
  resize();
  start();
  if (resumed) {
    setPaused(true);
    showOverlay('接着上一局', '', '继续');
  }

  return () => {
    persist();
    cancelAnimationFrame(raf);
    running = false;
    answer = null;
    if (confirmBox.open) confirmBox.close();
    themeWatch.disconnect();
    sizeWatch.disconnect();
    recordsWatch.disconnect();
    reducedQuery.removeEventListener('change', onMotionPrefChange);
    window.removeEventListener('click', onLinkClick, true);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', persist);
    ding.close();
  };
}
