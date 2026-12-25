export type StageId = 'island' | 'launch' | 'space';

export interface StageTransition<TPayload = unknown> {
  readonly next: StageId;
  /** When true, hard-dispose (`dispose()`) the outgoing stage right on handoff. */
  readonly disposePrevious?: boolean;
  readonly payload?: TPayload;
}

export interface StageModule<TInput = unknown, TPayload = unknown> {
  readonly id: StageId;
  enter(payload?: TPayload): void;
  update(dt: number, input: TInput): StageTransition | null;
  dispose(): void;
}

export interface StageDirectorHooks {
  readonly onTransition?: (from: StageId | null, to: StageId) => void;
  readonly onUnregisteredTarget?: (
    from: StageId,
    missingTarget: StageId,
    payload?: unknown,
  ) => void;
}

/**
 * Strictly decoupled 3-Stage Director (`IslandStage` -> `LaunchStage` -> `SpaceStage`).
 * Keeps ground island riding, offshore liftoff choreography, and future Space Chapter
 * isolated without cross-stage conditionals, and enforces deterministic VRAM disposal.
 */
export class StageDirector<TInput = unknown> {
  private readonly factories = new Map<StageId, () => StageModule<TInput, unknown>>();
  private readonly activeInstances = new Map<StageId, StageModule<TInput, unknown>>();
  private readonly hooks: StageDirectorHooks;
  private current: StageModule<TInput, unknown> | null = null;
  private disposed = false;

  constructor(hooks: StageDirectorHooks = {}) {
    this.hooks = hooks;
  }

  get currentId(): StageId | null {
    return this.current?.id ?? null;
  }

  get currentStage(): StageModule<TInput, unknown> | null {
    return this.current;
  }

  has(id: StageId): boolean {
    return this.factories.has(id) || this.activeInstances.has(id);
  }

  register<TPayload = unknown>(stage: StageModule<TInput, TPayload>): this {
    this.activeInstances.set(stage.id, stage as StageModule<TInput, unknown>);
    return this;
  }

  registerFactory<TPayload = unknown>(
    id: StageId,
    factory: () => StageModule<TInput, TPayload>,
  ): this {
    this.factories.set(id, factory as () => StageModule<TInput, unknown>);
    return this;
  }

  transitionTo(
    nextId: StageId,
    options: { readonly disposePrevious?: boolean; readonly payload?: unknown } = {},
  ): boolean {
    if (this.disposed) return false;
    const prev = this.current;
    const prevId = prev?.id ?? null;

    if (!this.has(nextId)) {
      if (prev && options.disposePrevious) {
        this.disposeStage(prev);
      }
      this.current = null;
      if (prevId !== null) {
        this.hooks.onUnregisteredTarget?.(prevId, nextId, options.payload);
      }
      return false;
    }

    if (prev && prev.id !== nextId && options.disposePrevious) {
      this.disposeStage(prev);
    }

    const next = this.resolveStage(nextId);
    if (!next) return false;

    this.current = next;
    next.enter(options.payload);
    this.hooks.onTransition?.(prevId, nextId);
    return true;
  }

  disposeById(id: StageId): void {
    const inst = this.activeInstances.get(id);
    if (!inst) return;
    this.disposeStage(inst);
    if (this.current?.id === id) {
      this.current = null;
    }
  }

  update(dt: number, input: TInput): void {
    if (this.disposed || !this.current) return;
    const transition = this.current.update(dt, input);
    if (!transition) return;
    this.transitionTo(transition.next, {
      disposePrevious: transition.disposePrevious,
      payload: transition.payload,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const inst of Array.from(this.activeInstances.values())) {
      inst.dispose();
    }
    this.activeInstances.clear();
    this.factories.clear();
    this.current = null;
  }

  private resolveStage(id: StageId): StageModule<TInput, unknown> | null {
    const existing = this.activeInstances.get(id);
    if (existing) return existing;
    const factory = this.factories.get(id);
    if (!factory) return null;
    const created = factory();
    this.activeInstances.set(id, created);
    return created;
  }

  private disposeStage(stage: StageModule<TInput, unknown>): void {
    this.activeInstances.delete(stage.id);
    stage.dispose();
  }
}
