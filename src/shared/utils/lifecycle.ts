export type CleanupFn = () => void;

// Astro 可能在页面事件之后才执行入口脚本。同一根节点只挂载一次，交换前释放旧实例。
export function onPageMount(setup: () => CleanupFn | undefined, selector?: string): void {
  let cleanup: CleanupFn | undefined;
  let mounted: Element | null = null;

  function unmount() {
    const dispose = cleanup;
    mounted = null;
    cleanup = undefined;
    dispose?.();
  }
  function mount() {
    const root = selector ? document.querySelector(selector) : document.body;
    if (root && mounted === root) return;
    unmount();
    if (selector && !root) return;
    cleanup = setup();
    mounted = root;
  }

  document.addEventListener('astro:before-swap', unmount);
  document.addEventListener('astro:page-load', mount);
  if (document.body) mount();
}
