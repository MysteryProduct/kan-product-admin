'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { usePermissions } from '@/hooks/usePermissions';
import type { Guide } from '@/manual/guides';
import { readableGuide } from '@/manual/library';

export const HELP_BUTTON_ID = 'ka-help-button';

interface HelpContextType {
  /** This page's guide; null when it has none this employee may read. */
  guide: Guide | null;
  open: boolean;
  articleId: string | null;
  query: string;
  toggle: () => void;
  /** Closes the panel and gives focus back to the help button. */
  close: () => void;
  showArticle: (id: string | null) => void;
  setQuery: (query: string) => void;
}

const HelpContext = createContext<HelpContextType | null>(null);

/** The help panel's state. It never navigates, so whatever is typed on the page stays. */
export function HelpProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { can } = usePermissions();
  const guide = useMemo(() => readableGuide(pathname, can), [pathname, can]);
  const [wanted, setWanted] = useState(false);
  const [articleId, setArticleId] = useState<string | null>(guide?.articleId ?? null);
  const [query, setQuery] = useState('');
  const [seenPath, setSeenPath] = useState(pathname);

  // Another page: start from that page's help, and close where there is none.
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setArticleId(guide?.articleId ?? null);
    setQuery('');
    if (!guide) setWanted(false);
  }

  const close = useCallback(() => {
    setWanted(false);
    requestAnimationFrame(() => document.getElementById(HELP_BUTTON_ID)?.focus());
  }, []);

  const value = useMemo<HelpContextType>(
    () => ({
      guide,
      open: wanted && guide !== null,
      articleId,
      query,
      toggle: () => {
        if (wanted) close();
        else {
          setArticleId(guide?.articleId ?? null);
          setQuery('');
          setWanted(true);
        }
      },
      close,
      showArticle: setArticleId,
      setQuery,
    }),
    [guide, wanted, articleId, query, close],
  );
  return <HelpContext.Provider value={value}>{children}</HelpContext.Provider>;
}

/** null outside the provider (a page the employee may not open has no help). */
export const useHelp = () => useContext(HelpContext);
