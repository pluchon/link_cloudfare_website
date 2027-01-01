import { onPageMount } from '@shared/utils/lifecycle';

onPageMount(() => {
  const lobby = document.querySelector('.game-body');
  if (!lobby) return;
  const onClick = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    const opener = event.target.closest<HTMLElement>('[data-open-rules], [data-open-album]');
    if (opener) {
      event.stopPropagation();
      const id = opener.dataset.openRules || opener.dataset.openAlbum;
      const dialog = id && document.getElementById(id);
      if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
      return;
    }
    const dialog = event.target.closest('dialog');
    if (
      dialog &&
      (event.target === dialog || event.target.closest('[data-close-rules],[data-close-album]'))
    )
      dialog.close();
  };
  lobby.addEventListener('click', onClick);
  return () => lobby.removeEventListener('click', onClick);
}, '.game-body');
