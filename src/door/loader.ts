import {
  type PortalLoaderUI,
  startPortalTransition,
} from '@shared/transition/portal-loader';

export type LoaderUI = PortalLoaderUI;

export function travel(href: string, title: string, ui: LoaderUI) {
  startPortalTransition({
    href,
    title,
    ui,
  });
}
