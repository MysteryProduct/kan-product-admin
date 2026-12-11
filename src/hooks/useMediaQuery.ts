'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Whether a CSS media query matches now. The server and the first paint answer false. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => list.removeEventListener('change', notify);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

function subscribePageWidth(notify: () => void) {
  const page = document.querySelector('.ka-page-area');
  if (!page) return () => {};
  const observer = new ResizeObserver(notify);
  observer.observe(page);
  return () => observer.disconnect();
}

/** Whether the page area (what the sidebar and the help panel leave) is at most this wide. False outside it. */
export const usePageAtMost = (width: number) =>
  useSyncExternalStore(
    subscribePageWidth,
    () => {
      const page = document.querySelector('.ka-page-area');
      return page !== null && page.clientWidth <= width;
    },
    () => false,
  );

/** Below 640px the admin turns menus, filters and dialogs into bottom sheets. */
export const useIsPhone = () => useMediaQuery('(max-width: 639px)');
