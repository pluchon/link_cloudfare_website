import { onPageMount } from '@shared/utils/lifecycle';

function wireGallery() {
  const root = document.querySelector<HTMLElement>('[data-gallery-grid]');
  if (!root) return;
  const section = root.closest('.gallery-body');
  const foot = section?.querySelector<HTMLElement>('[data-gallery-foot]');
  const more = section?.querySelector<HTMLButtonElement>('[data-gallery-more]');
  const moreLabel = more?.querySelector<HTMLElement>('[data-gallery-more-label]');
  const galleryEnd = section?.querySelector<HTMLElement>('[data-gallery-end]');
  const galleryEndLabel = galleryEnd?.querySelector<HTMLElement>('[data-gallery-end-label]');
  const empty = section?.querySelector<HTMLElement>('[data-gallery-empty]');
  const cells = Array.from(root.querySelectorAll<HTMLElement>('[data-gallery-item]'));
  const filterBtns = Array.from(
    section?.querySelectorAll<HTMLButtonElement>('[data-gallery-filter]') ?? [],
  );
  const dialog = document.querySelector<HTMLDialogElement>('#gallery-lightbox');
  const media = dialog?.querySelector<HTMLElement>('[data-lb-media]');
  const lbNo = dialog?.querySelector<HTMLElement>('[data-lb-no]');
  const lbCategory = dialog?.querySelector<HTMLElement>('[data-lb-category]');
  const lbCatIcon = dialog?.querySelector<SVGUseElement>('[data-lb-cat-icon]');
  const lbCutout = dialog?.querySelector<HTMLElement>('[data-lb-cutout]');
  const lbDate = dialog?.querySelector<HTMLTimeElement>('[data-lb-date]');
  const lbTitle = dialog?.querySelector<HTMLElement>('[data-lb-title]');
  const lbSummary = dialog?.querySelector<HTMLElement>('[data-lb-summary]');
  const lbStatus = dialog?.querySelector<HTMLElement>('[data-lb-status]');
  const download = dialog?.querySelector<HTMLAnchorElement>('[data-lb-download]');
  const prevBtn = dialog?.querySelector<HTMLButtonElement>('[data-lb-prev]');
  const nextBtn = dialog?.querySelector<HTMLButtonElement>('[data-lb-next]');
  if (!foot || !more || !galleryEnd || !empty || !dialog || !media || !lbStatus || !download)
    return;
  const events = new AbortController();
  const options = { signal: events.signal };

  const batchSize = 12;
  let matching = cells;
  let visibleCount = 0;
  let activeIndex = 0;
  let imageRequest = 0;
  let pendingImage: HTMLImageElement | undefined;

  const observer =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          ([entry]) => {
            if (entry?.isIntersecting) showBatch();
          },
          { rootMargin: '0px 0px 180px 0px' },
        )
      : null;

  const showBatch = (minVisible = 0) => {
    observer?.disconnect();
    const targetEnd = observer ? Math.max(visibleCount + batchSize, minVisible) : matching.length;
    matching.slice(visibleCount, targetEnd).forEach((cell) => {
      cell.hidden = false;
    });
    visibleCount = Math.min(targetEnd, matching.length);
    if (matching.length === 0) {
      foot.hidden = true;
      more.hidden = true;
      galleryEnd.hidden = true;
      return;
    }
    foot.hidden = false;
    if (visibleCount < matching.length) {
      more.hidden = false;
      galleryEnd.hidden = true;
      if (moreLabel) {
        moreLabel.textContent = `展开更多作品 · 已显示 ${visibleCount} / ${matching.length}`;
      }
      observer?.observe(more);
    } else {
      more.hidden = true;
      galleryEnd.hidden = false;
      if (galleryEndLabel) {
        galleryEndLabel.textContent = `已展示全部 ${String(matching.length).padStart(2, '0')} 幅作品`;
      }
    }
  };

  const selectCategory = (category: string) => {
    matching =
      category === '全部' ? cells : cells.filter((cell) => cell.dataset.category === category);
    for (const button of filterBtns)
      button.setAttribute('aria-pressed', String(button.dataset.galleryFilter === category));
    cells.forEach((cell) => {
      cell.hidden = true;
    });
    empty.hidden = matching.length > 0;
    visibleCount = 0;
    showBatch();
  };

  const openAt = (index: number, direction = 0) => {
    const target = matching[index];
    const src = target?.dataset.src;
    if (!src) return;
    if (index >= visibleCount) showBatch(index + 1);
    activeIndex = index;
    if (lbNo) lbNo.textContent = `NO.${target.dataset.id ?? '01'}`;
    if (lbCategory) lbCategory.textContent = target.dataset.category ?? '';
    if (lbCatIcon) {
      const iconId = target.dataset.iconId;
      if (iconId) lbCatIcon.setAttribute('href', `#${iconId}`);
      else lbCatIcon.removeAttribute('href');
    }
    if (lbCutout) lbCutout.hidden = target.dataset.cutout !== '1';
    if (lbDate) {
      const published = target.dataset.published ?? '';
      lbDate.textContent = published;
      lbDate.dateTime = published;
    }
    if (lbTitle) lbTitle.textContent = target.dataset.title ?? '';
    if (lbSummary) lbSummary.textContent = target.dataset.summary ?? '';
    if (prevBtn) prevBtn.disabled = matching.length <= 1;
    if (nextBtn) nextBtn.disabled = matching.length <= 1;

    const request = ++imageRequest;
    lbStatus.textContent = '正在加载原图…';
    lbStatus.hidden = false;
    download.href = src;
    if (!dialog.open) {
      media.replaceChildren();
      dialog.showModal();
    }

    pendingImage?.removeAttribute('src');
    const image = new Image();
    pendingImage = image;
    image.alt = target.dataset.title ?? '';
    image.src = src;
    void image.decode().then(
      () => {
        if (request !== imageRequest || !dialog.open) return;
        pendingImage = undefined;
        const previous = media.lastElementChild;
        if (previous instanceof HTMLImageElement) {
          previous.previousElementSibling?.remove();
          previous.setAttribute('aria-hidden', 'true');
          previous.dataset.outgoing = '';
          previous.style.setProperty('--gallery-image-direction', String(-direction));
          previous.addEventListener('animationend', () => previous.remove(), { once: true });
        }
        image.style.setProperty('--gallery-image-direction', String(previous ? direction : 0));
        media.append(image);
        lbStatus.hidden = true;
      },
      () => {
        if (request !== imageRequest || !dialog.open) return;
        pendingImage = undefined;
        media.replaceChildren();
        lbStatus.textContent = '原图加载失败。';
      },
    );
  };

  function step(delta: number) {
    if (matching.length > 1)
      openAt((activeIndex + delta + matching.length) % matching.length, delta);
  }

  filterBtns.forEach((button) => {
    button.addEventListener(
      'click',
      () => selectCategory(button.dataset.galleryFilter ?? '全部'),
      options,
    );
  });

  more.addEventListener('click', () => showBatch(), options);

  root.addEventListener(
    'click',
    (event) => {
      const hit = (event.target as HTMLElement).closest('[data-open-gallery]');
      const cell = hit?.closest<HTMLElement>('[data-gallery-item]');
      if (cell) openAt(matching.indexOf(cell));
    },
    options,
  );

  prevBtn?.addEventListener('click', () => step(-1), options);
  nextBtn?.addEventListener('click', () => step(1), options);

  dialog.addEventListener(
    'click',
    (e) => {
      if (e.target === dialog || (e.target as HTMLElement).closest('[data-lb-close]')) {
        dialog.close();
      }
    },
    options,
  );

  dialog.addEventListener(
    'close',
    () => {
      if (dialog.open) return;
      imageRequest++;
      pendingImage?.removeAttribute('src');
      pendingImage = undefined;
      media.replaceChildren();
    },
    options,
  );

  dialog.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      }
    },
    options,
  );

  selectCategory('全部');
  return () => {
    events.abort();
    imageRequest++;
    pendingImage?.removeAttribute('src');
    observer?.disconnect();
    if (dialog.open) dialog.close();
  };
}
onPageMount(wireGallery, '[data-gallery-grid]');
