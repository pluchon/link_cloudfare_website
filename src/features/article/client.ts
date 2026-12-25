import { onPageMount } from '@shared/utils/lifecycle';

function enhanceCode(pre: HTMLPreElement) {
  if (pre.dataset.enhanced === '1') return;
  pre.dataset.enhanced = '1';

  const wrapper = document.createElement('div');
  wrapper.className = 'code-block';
  pre.replaceWith(wrapper);
  wrapper.appendChild(pre);

  const code = pre.querySelector('code');
  const lang = code?.getAttribute('data-language');
  if (lang && lang !== 'plaintext') {
    const tag = document.createElement('span');
    tag.className = 'code-block__lang';
    tag.textContent = lang;
    wrapper.appendChild(tag);
  }

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'code-block__copy';
  btn.textContent = 'COPY';
  btn.addEventListener('click', () => {
    navigator.clipboard.writeText(pre.textContent ?? '').then(
      () => {
        btn.textContent = 'COPIED';
        btn.dataset.copied = '1';
        setTimeout(() => {
          btn.textContent = 'COPY';
          btn.dataset.copied = '';
        }, 1600);
      },
      () => {
        btn.textContent = 'FAILED';
        setTimeout(() => {
          btn.textContent = 'COPY';
        }, 1600);
      },
    );
  });
  wrapper.appendChild(btn);

  // 触屏下代码块被截断时给一个展开按钮。
  // 竖滚已经在 CSS 里关掉了，不然手指想滚页面会先滚到代码块里去
  if (pre.scrollHeight > pre.clientHeight + 4) {
    wrapper.dataset.clipped = '1';

    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'code-block__more';
    more.textContent = '展开全部';
    more.addEventListener('click', () => {
      const open = wrapper.dataset.expanded === '1';
      if (open) {
        // 收起前先把视口拉回代码块顶部，否则会停在页面很下面
        const top = wrapper.getBoundingClientRect().top + window.pageYOffset - 90;
        wrapper.dataset.expanded = '';
        more.textContent = '展开全部';
        window.scrollTo({ top, behavior: 'instant' });
      } else {
        wrapper.dataset.expanded = '1';
        more.textContent = '收起';
      }
    });
    wrapper.appendChild(more);
  }
}

function mountToc(signal: AbortSignal) {
  const links = document.querySelectorAll<HTMLElement>('[data-toc-link]');
  if (!links.length) return;
  const map = new Map<string, HTMLElement>();
  for (const link of links) {
    if (link.dataset.tocLink) map.set(link.dataset.tocLink, link);
  }

  const rail = document.querySelector('.rail');
  function setFold(btn: Element, open: boolean) {
    const subs = btn.closest('.rail__group')?.querySelector<HTMLElement>('[data-rail-subs]');
    if (!subs) return;
    btn.setAttribute('aria-expanded', String(open));
    subs.hidden = !open;
  }
  rail?.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      const btn = event.target.closest('[data-rail-fold]');
      if (!btn) return;
      event.preventDefault();
      setFold(btn, btn.getAttribute('aria-expanded') !== 'true');
    },
    { signal },
  );
  let current: HTMLElement | undefined;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const item of entries) {
        if (!item.isIntersecting) continue;
        const active = map.get(item.target.id);
        if (!active || current === active) continue;
        if (current) current.dataset.active = '';
        active.dataset.active = '1';
        current = active;
        const group = active.closest('.rail__group');
        rail?.querySelectorAll('[data-rail-fold]').forEach((btn) => {
          setFold(btn, btn.closest('.rail__group') === group);
        });
      }
    },
    { rootMargin: '-90px 0px -70% 0px', threshold: 0 },
  );
  for (const id of map.keys()) {
    const target = document.getElementById(id);
    if (target) observer.observe(target);
  }
  return observer;
}

onPageMount(() => {
  const bar = document.getElementById('reading-progress');
  const article = document.querySelector('.prose');
  if (!bar || !article) return;
  const controller = new AbortController();
  const { signal } = controller;
  const observer = mountToc(signal);
  article.querySelectorAll<HTMLPreElement>('pre:not(.mermaid)').forEach(enhanceCode);
  let frame: number | undefined;
  function update() {
    frame = undefined;
    const rect = article?.getBoundingClientRect();
    if (!rect || !bar) return;
    const total = rect.height - window.innerHeight;
    const ratio = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
    bar.style.width = `${ratio * 100}%`;
  }
  function schedule() {
    frame ??= requestAnimationFrame(update);
  }
  document.addEventListener('scroll', schedule, { passive: true, signal });
  window.addEventListener('resize', schedule, { signal });
  update();
  return () => {
    controller.abort();
    observer?.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
});
