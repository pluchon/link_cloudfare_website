/**
 * Unified Astro ClientRouter page lifecycle helper.
 * Ensures mount callbacks run on each navigation and clean up cleanly before swap,
 * avoiding scattered `window.__*` flags and leaked listeners.
 */
export type CleanupFn = () => void;

export function onPageMount(setup: () => CleanupFn | undefined): void {
  let cleanup: CleanupFn | undefined;

  const runMount = () => {
    cleanup?.();
    cleanup = setup();
  };

  const runCleanup = () => {
    cleanup?.();
    cleanup = undefined;
  };

  document.addEventListener('astro:page-load', runMount);
  document.addEventListener('astro:before-swap', runCleanup);
}
