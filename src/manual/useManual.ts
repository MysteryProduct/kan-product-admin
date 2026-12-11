'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { canReadArticle } from './library';
import type { ManualArticle } from './types';

let loaded: ManualArticle[] | null = null;

/** The articles, fetched the first time `active` is true. `articles` holds those this employee may read. */
export function useManual(active: boolean) {
  const { can } = usePermissions();
  const [all, setAll] = useState(loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active || all) return;
    let current = true;
    import('./content')
      .then((content) => {
        loaded = content.articles;
        if (current) setAll(loaded);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [active, all, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((count) => count + 1);
  }, []);

  const articles = useMemo(() => all?.filter((article) => canReadArticle(article, can)) ?? [], [all, can]);
  return { all, articles, status: all ? ('ready' as const) : failed ? ('failed' as const) : ('loading' as const), retry };
}
