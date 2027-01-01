export type SessionState = 'loading' | 'ready' | 'playing' | 'paused' | 'finished';

const SWIPE_DISTANCE = 40;
const LONG_PRESS_MS = 450;

interface RideActions {
  state(): SessionState;
  ready(): boolean;
  restarting(): boolean;
  canRestart(): boolean;
  startRide(): void;
  stepCharacter(delta: number): void;
  toggleMute(): void;
  togglePause(): void;
}

export function bindRideInput(root: HTMLElement, stage: HTMLElement, actions: RideActions) {
  const { startRide, stepCharacter, toggleMute, togglePause } = actions;
  const stickEl = root.querySelector<HTMLElement>('[data-stick]');
  const knobEl = root.querySelector<HTMLElement>('[data-knob]');
  const boostBtn = root.querySelector<HTMLButtonElement>('[data-boost-btn]');
  const keys = { left: false, right: false, dash: false, turbo: false };
  let spaceStarted = false;
  let readyPress: { id: number; x: number; y: number; at: number } | null = null;
  let touchPointerId: number | null = null;
  let boostPointerId: number | null = null;
  let touchOriginX = 0;
  let touchOriginY = 0;
  let touchSteer = 0;
  let touchDashHeld = false;
  let touchTurboHeld = false;

  const resetTouchStick = (): void => {
    if (touchPointerId !== null && stage.hasPointerCapture(touchPointerId)) {
      try {
        stage.releasePointerCapture(touchPointerId);
      } catch {
        // Ignore already-released pointer
      }
    }
    touchPointerId = null;
    touchSteer = 0;
    touchDashHeld = false;
    if (stickEl) {
      delete stickEl.dataset.held;
      delete stickEl.dataset.dash;
    }
    if (knobEl) knobEl.style.transform = 'translate(0px, 0px)';
  };

  const resetTouchBoost = (): void => {
    if (boostPointerId !== null && boostBtn?.hasPointerCapture(boostPointerId)) {
      try {
        boostBtn.releasePointerCapture(boostPointerId);
      } catch {
        // Ignore already-released pointer
      }
    }
    boostPointerId = null;
    touchTurboHeld = false;
    if (boostBtn) delete boostBtn.dataset.held;
  };

  const resetAllTouchControls = (): void => {
    readyPress = null;
    resetTouchStick();
    resetTouchBoost();
  };

  const onWindowBlur = (): void => {
    keys.left = false;
    keys.right = false;
    keys.dash = false;
    keys.turbo = false;
    spaceStarted = false;
    resetAllTouchControls();
  };
  window.addEventListener('blur', onWindowBlur);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      keys.left = true;
      if (!event.repeat && actions.state() === 'ready') stepCharacter(-1);
      if (actions.state() === 'playing') event.preventDefault();
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      keys.right = true;
      if (!event.repeat && actions.state() === 'ready') stepCharacter(1);
      if (actions.state() === 'playing') event.preventDefault();
    } else if (
      event.code === 'ArrowUp' ||
      event.code === 'KeyW' ||
      event.code === 'ShiftLeft' ||
      event.code === 'ShiftRight'
    ) {
      keys.dash = true;
      if (actions.state() === 'playing') event.preventDefault();
    } else if (event.code === 'Space') {
      if (target?.closest('button, a')) return;
      if (!event.repeat && actions.state() !== 'playing') {
        if (actions.ready()) {
          startRide();
          spaceStarted = true;
        }
        event.preventDefault();
        return;
      }
      if (!spaceStarted && actions.state() === 'playing') {
        keys.turbo = true;
      }
      event.preventDefault();
    } else if (event.code === 'Enter' && actions.state() !== 'playing') {
      if (!target?.closest('button, a')) {
        startRide();
        event.preventDefault();
      }
    } else if (event.code === 'KeyP' || event.code === 'Escape') {
      if (!event.repeat && (actions.state() === 'playing' || actions.state() === 'paused')) {
        togglePause();
        event.preventDefault();
      }
    } else if (event.code === 'KeyM') {
      if (!event.repeat) {
        toggleMute();
        event.preventDefault();
      }
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') keys.left = false;
    else if (event.code === 'ArrowRight' || event.code === 'KeyD') keys.right = false;
    else if (
      event.code === 'ArrowUp' ||
      event.code === 'KeyW' ||
      event.code === 'ShiftLeft' ||
      event.code === 'ShiftRight'
    ) {
      keys.dash = false;
    } else if (event.code === 'Space') {
      spaceStarted = false;
      keys.turbo = false;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // Ready click/swipe + Pause backdrop click + Playing single-finger touch steering
  const onStagePointerDown = (event: PointerEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, select, label, [data-picks], [data-spawn-select]')) return;

    if (actions.state() === 'loading' || actions.restarting()) return;

    if (actions.state() === 'ready') {
      if (!actions.ready()) return;
      readyPress = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: performance.now(),
      };
      return;
    }

    if (actions.state() === 'paused') {
      togglePause();
      return;
    }

    if (actions.state() === 'finished') {
      if (actions.canRestart()) {
        startRide();
      }
      return;
    }

    if (touchPointerId !== null) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    // 确认进入摇杆控制前，屏蔽右侧 35% 空白区起手（避免右手按偏加速键时抢占摇杆）
    const stageRect = stage.getBoundingClientRect();
    if (
      !target?.closest('[data-stick]') &&
      event.clientX > stageRect.left + stageRect.width * 0.65
    ) {
      return;
    }

    touchPointerId = event.pointerId;
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {
      // Fallback to window listeners
    }
    touchSteer = 0;
    touchDashHeld = false;

    if (stickEl && target?.closest('[data-stick]')) {
      // 固定摇杆模式：落在摇杆及其隐藏扩大热区内时，以摇杆视觉圆心为基准，轻点边缘即可立即转向
      const sRect = stickEl.getBoundingClientRect();
      touchOriginX = sRect.left + sRect.width * 0.5;
      touchOriginY = sRect.top + sRect.height * 0.5;
      stickEl.dataset.held = '1';
      updateStick(event);
    } else {
      // 舞台其余区域拖滑仍可流畅转向，但摇杆始终固定停靠在左下角状态面板正上方，不再乱跳
      touchOriginX = event.clientX;
      touchOriginY = event.clientY;
      if (stickEl) {
        stickEl.dataset.held = '1';
      }
    }
  };

  const onStagePointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== touchPointerId) return;
    updateStick(event);
  };

  function updateStick(event: PointerEvent) {
    const dx = event.clientX - touchOriginX;
    const dy = event.clientY - touchOriginY;
    const maxRadius = 34;
    touchSteer = Math.max(-1, Math.min(1, dx / maxRadius));
    touchDashHeld = dy / maxRadius < -0.5;
    if (stickEl) {
      stickEl.toggleAttribute('data-dash', touchDashHeld);
    }
    if (knobEl) {
      const len = Math.hypot(dx, dy);
      const scale = len > maxRadius ? maxRadius / len : 1;
      knobEl.style.transform = `translate(${(dx * scale).toFixed(1)}px, ${(dy * scale).toFixed(1)}px)`;
    }
  }

  const onStagePointerUp = (event: PointerEvent): void => {
    if (readyPress && event.pointerId === readyPress.id) {
      const dx = event.clientX - readyPress.x;
      const dy = event.clientY - readyPress.y;
      const held = performance.now() - readyPress.at;
      readyPress = null;
      if (event.type === 'pointerup' && actions.state() === 'ready' && actions.ready()) {
        if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.2) {
          stepCharacter(dx < 0 ? 1 : -1);
        } else if (Math.hypot(dx, dy) <= 14 && held <= LONG_PRESS_MS) {
          startRide();
        }
      }
      return;
    }
    if (event.pointerId !== touchPointerId) return;
    resetTouchStick();
  };

  const onStageContextMenu = (event: Event): void => {
    if (actions.state() === 'playing') event.preventDefault();
  };

  stage.addEventListener('pointerdown', onStagePointerDown);
  stage.addEventListener('lostpointercapture', onStagePointerUp);
  stage.addEventListener('contextmenu', onStageContextMenu);
  window.addEventListener('pointermove', onStagePointerMove);
  window.addEventListener('pointerup', onStagePointerUp);
  window.addEventListener('pointercancel', onStagePointerUp);

  const onBoostDown = (event: PointerEvent): void => {
    if (actions.state() !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (boostPointerId !== null && boostPointerId !== event.pointerId) return;
    boostPointerId = event.pointerId;
    touchTurboHeld = true;
    if (boostBtn) {
      boostBtn.dataset.held = '1';
      try {
        boostBtn.setPointerCapture(event.pointerId);
      } catch {
        // Fallback to window listeners
      }
    }
  };
  const onBoostUp = (event: PointerEvent): void => {
    if (boostPointerId === null || event.pointerId !== boostPointerId) return;
    resetTouchBoost();
  };
  boostBtn?.addEventListener('pointerdown', onBoostDown);
  boostBtn?.addEventListener('lostpointercapture', onBoostUp);
  window.addEventListener('pointerup', onBoostUp);
  window.addEventListener('pointercancel', onBoostUp);

  return {
    resetTouch: resetAllTouchControls,
    get steer() {
      const keySteer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      return Math.abs(touchSteer) > 0.02 ? touchSteer : keySteer;
    },
    get dash() {
      return keys.dash || touchDashHeld;
    },
    get turbo() {
      return keys.turbo || touchTurboHeld;
    },
    dispose() {
      onWindowBlur();
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      stage.removeEventListener('pointerdown', onStagePointerDown);
      stage.removeEventListener('lostpointercapture', onStagePointerUp);
      stage.removeEventListener('contextmenu', onStageContextMenu);
      window.removeEventListener('pointermove', onStagePointerMove);
      window.removeEventListener('pointerup', onStagePointerUp);
      window.removeEventListener('pointercancel', onStagePointerUp);
      boostBtn?.removeEventListener('pointerdown', onBoostDown);
      boostBtn?.removeEventListener('lostpointercapture', onBoostUp);
      window.removeEventListener('pointerup', onBoostUp);
      window.removeEventListener('pointercancel', onBoostUp);
    },
  };
}
