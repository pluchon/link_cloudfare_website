function wireGameModals() {
  document
    .querySelectorAll<HTMLButtonElement>('[data-open-rules], [data-open-album]')
    .forEach((btn) => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.openRules || btn.dataset.openAlbum;
        const dialog = id ? (document.getElementById(id) as HTMLDialogElement | null) : null;
        dialog?.showModal();
      });
    });

  document
    .querySelectorAll<HTMLDialogElement>('.game-rules-modal, .game-album-modal')
    .forEach((dialog) => {
      if (dialog.dataset.wired) return;
      dialog.dataset.wired = '1';
      dialog.addEventListener('click', (e) => {
        if (
          e.target === dialog ||
          (e.target as HTMLElement).closest('[data-close-rules], [data-close-album]')
        ) {
          dialog.close();
        }
      });
    });
}

wireGameModals();
document.addEventListener('astro:page-load', wireGameModals);
