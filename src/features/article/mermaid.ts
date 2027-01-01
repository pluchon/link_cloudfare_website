import { onPageMount } from '@shared/utils/lifecycle';

// 仅在图靠近视口时加载 ESM，普通文章不下载绘图库。
const MERMAID_ESM = 'https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs';
function palette() {
  const css = getComputedStyle(document.documentElement);
  function v(name: string, fallback: string) {
    return (css.getPropertyValue(name) || '').trim() || fallback;
  }
  const dark = document.documentElement.dataset.theme === 'dark';
  const line = v('--line-strong', dark ? '#3a3b42' : '#c9c6be');
  const fg = v('--fg', dark ? '#e9e8e4' : '#16171a');

  // 让图跟着站点色板走：底色用下沉背景，线条用发丝线的强色，
  // 强调色只用在标注上，不做面积填充——和全站视觉规则一致
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    // 标签用 SVG <text> 而不是 foreignObject 里的 HTML。
    // HTML 标签是在页面 CSS 环境下量尺寸、又在另一套 CSS 下渲染的，
    // 两边对不上就会把文字裁掉一截（实测边标签溢出 8px）。
    // SVG 文本在同一个坐标系里量和画，页面样式碰不到它；<br/> 照常换行
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    fontFamily: v('--font-sans', 'sans-serif'),
    theme: 'base',
    themeVariables: {
      background: v('--bg', dark ? '#101114' : '#fcfcfa'),
      primaryColor: v('--bg-sunken', dark ? '#0b0c0e' : '#f6f5f1'),
      primaryTextColor: fg,
      primaryBorderColor: line,
      secondaryColor: v('--bg-elev', dark ? '#16171b' : '#ffffff'),
      secondaryTextColor: fg,
      secondaryBorderColor: line,
      tertiaryColor: v('--bg-sunken', dark ? '#0b0c0e' : '#f6f5f1'),
      tertiaryTextColor: fg,
      tertiaryBorderColor: line,
      lineColor: line,
      textColor: fg,
      mainBkg: v('--bg-sunken', dark ? '#0b0c0e' : '#f6f5f1'),
      nodeBorder: line,
      clusterBkg: 'transparent',
      clusterBorder: v('--line', dark ? '#26272c' : '#e3e1db'),
      titleColor: fg,
      edgeLabelBackground: v('--bg', dark ? '#101114' : '#fcfcfa'),
      noteBkgColor: v('--accent-wash', 'rgba(198,70,47,0.07)'),
      noteTextColor: fg,
      noteBorderColor: v('--accent', '#c6462f'),
    },
  };
}

interface Mermaid {
  initialize(config: ReturnType<typeof palette>): void;
  render(
    id: string,
    source: string,
  ): Promise<{ svg: string; bindFunctions?: (root: HTMLElement) => void }>;
}

let loader: Promise<Mermaid> | undefined;
let sequence = 0;
function loadMermaid(): Promise<Mermaid> {
  loader ??= import(/* @vite-ignore */ MERMAID_ESM)
    .then((module) => module.default as Mermaid)
    .catch((error) => {
      loader = undefined;
      throw error;
    });
  return loader;
}

onPageMount(() => {
  const blocks = document.querySelectorAll<HTMLElement>('pre.mermaid');
  if (!blocks.length) return;
  let active = true;
  const pending = new WeakMap<HTMLElement, number>();
  async function draw(pre: HTMLElement) {
    const source = pre.dataset.src ?? pre.textContent ?? '';
    if (!source.trim()) return;
    pre.dataset.src = source;
    const id = ++sequence;
    pending.set(pre, id);
    const current = () => active && pre.isConnected && pending.get(pre) === id;
    try {
      const mermaid = await loadMermaid();
      if (!current()) return;
      mermaid.initialize(palette());
      const output = await mermaid.render(`nn-mmd-${id}`, source);
      if (!current()) return;
      pre.innerHTML = output.svg;
      pre.dataset.ready = '1';
      output.bindFunctions?.(pre);
    } catch (error) {
      if (!current()) return;
      pre.dataset.ready = 'error';
      pre.textContent = source;
      console.error('[mermaid] 渲染失败', error);
    }
  }
  const theme = new MutationObserver(() => {
    for (const pre of blocks) {
      if (pending.has(pre)) void draw(pre);
    }
  });
  theme.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-palette'] });
  let observer: IntersectionObserver | undefined;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(
      (entries, self) => {
        if (!active) return;
        for (const entry of entries) {
          if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
          self.unobserve(entry.target);
          void draw(entry.target);
        }
      },
      { rootMargin: '400px 0px' },
    );
    for (const block of blocks) observer.observe(block);
  } else {
    for (const block of blocks) void draw(block);
  }
  return () => {
    active = false;
    theme.disconnect();
    observer?.disconnect();
  };
});
