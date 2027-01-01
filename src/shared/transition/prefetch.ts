import { roomAssets } from '@shared/assets/room';
import { canPrefetch } from '@shared/utils/network';

interface Prefetch {
  promise: Promise<void>;
  ratio: number;
  cancel: () => void;
}

// 初次聚焦、确认跳转共用一次请求。短期内再次访问仍由浏览器校验 HTTP 缓存。
const requests = new Map<string, Prefetch>();
const TIMEOUT_MS = 8000;
const REUSE_MS = 30000;

function collectModules(html: string, base: URL) {
  // template 内容不会激活图片、iframe 等子资源。缩略图和装饰图由目标页自己调度。
  const template = document.createElement('template');
  template.innerHTML = html;
  const files = new Set<string>();
  for (const el of template.content.querySelectorAll(
    'link[rel="stylesheet"], link[rel="modulepreload"], script[type="module"][src]',
  )) {
    const file = el.getAttribute('href') || el.getAttribute('src');
    if (!file) continue;
    const url = new URL(file, base);
    if (url.origin === base.origin) files.add(url.href);
  }
  if (base.pathname === '/') {
    files.add(new URL(roomAssets.study_room, base).href);
    files.add(new URL('/room/draco/draco_decoder.wasm', base).href);
    files.add(new URL('/room/draco/draco_wasm_wrapper.js', base).href);
  }
  return files;
}

async function prepare(url: URL, signal: AbortSignal, task: Prefetch) {
  const response = await fetch(url, { signal, redirect: 'error' });
  if (
    !response.ok ||
    response.redirected ||
    !response.headers.get('content-type')?.includes('text/html')
  ) {
    throw new Error('Target page unavailable');
  }
  const files = collectModules(await response.text(), url);
  task.ratio = 0.28;
  let loaded = 0;
  await Promise.all(
    [...files].map(async (file) => {
      const res = await fetch(file, { signal, redirect: 'error' });
      if (!res.ok || res.redirected) throw new Error('Asset unavailable');
      await res.blob();
      task.ratio = 0.28 + 0.71 * (++loaded / files.size);
    }),
  );
  task.ratio = 1;
}

export function prefetchTargetAssets(href: string): Prefetch | undefined {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin || !canPrefetch()) return;
  url.hash = '';
  const key = url.href;
  const existing = requests.get(key);
  if (existing) return existing;

  const controller = new AbortController();
  const forget = () => {
    if (requests.get(key) === task) requests.delete(key);
  };
  const cancel = () => {
    forget();
    controller.abort();
  };
  const timer = setTimeout(cancel, TIMEOUT_MS);
  const task: Prefetch = { ratio: 0.04, cancel, promise: Promise.resolve() };
  requests.set(key, task);
  task.promise = prepare(url, controller.signal, task)
    .then(() => {
      setTimeout(forget, REUSE_MS);
    }, cancel)
    .finally(() => clearTimeout(timer));
  return task;
}
