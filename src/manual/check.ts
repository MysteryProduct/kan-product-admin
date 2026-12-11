import { GUIDE_PAGES, OVERVIEW_PAGE, type GuidePage } from './guides';
import type { ManualArticle } from './types';

export interface ManualFacts {
  pages?: GuidePage[];
  menuOfPath: (path: string) => string | null;
  fileExists: (src: string) => boolean;
  /** Whether the app has this route; `*` stands for a dynamic segment. */
  routeExists: (path: string) => boolean;
}

/** Every mistake in the manual's content, each naming its article or page. Used by the test only. */
export function manualMistakes(articles: ManualArticle[], { pages = GUIDE_PAGES, menuOfPath, fileExists, routeExists }: ManualFacts): string[] {
  const mistakes: string[] = [];
  const ids = new Set(articles.map((article) => article.id));
  const keys = new Set([OVERVIEW_PAGE, ...pages.map((page) => page.key)]);

  articles.forEach((article, index) => {
    const wrong = (what: string) => mistakes.push(`${article.id}: ${what}`);
    if (articles.findIndex((other) => other.id === article.id) !== index) wrong('duplicate id');
    for (const key of [article.page, ...(article.alsoOn ?? [])]) if (!keys.has(key)) wrong(`unknown page "${key}"`);
    for (const link of [article.next, ...(article.requires ?? []).map((need) => need.article)])
      if (link && !ids.has(link)) wrong(`link to unknown article "${link}"`);
    for (const step of article.steps ?? [])
      if (step.image && !fileExists(step.image.src)) wrong(`missing image "${step.image.src}"`);
  });

  for (const page of pages) {
    const menu = menuOfPath(page.path);
    if (menu === null || !routeExists(page.path)) mistakes.push(`${page.key}: unknown route "${page.path}"`);
    else if (menu !== page.menu) mistakes.push(`${page.key}: menu "${page.menu}" but the route checks "${menu}"`);
    for (const [route, id] of Object.entries(page.articleRoutes ?? {})) {
      if (!route.startsWith(`${page.path}/`) || !routeExists(route)) mistakes.push(`${page.key}: unknown route "${route}"`);
      if (!ids.has(id)) mistakes.push(`${page.key}: route opens unknown article "${id}"`);
    }
    if (!articles.some((article) => article.page === page.key)) mistakes.push(`${page.key}: page has no article`);
  }
  return mistakes;
}
