import { GUIDE_PAGES, guideFor, guideMenus, guidePage, OVERVIEW_PAGE, type Guide, type GuidePage } from './guides';
import type { ManualArticle } from './types';

type Can = (menu: string, action: 'view') => boolean;

const canReadPage = (page: GuidePage, can: Can) => guideMenus(page).some((menu) => can(menu, 'view'));

/** The help for an Admin path, or null when the page has none this person may read. */
export function readableGuide(pathname: string, can: Can): Guide | null {
  const guide = guideFor(pathname);
  return guide && canReadPage(guide.page, can) ? guide : null;
}

/** An article follows its page's menu permission; overview articles are for everyone signed in. */
export function canReadArticle(article: ManualArticle, can: Can): boolean {
  if (article.page === OVERVIEW_PAGE) return true;
  const page = guidePage(article.page);
  return Boolean(page && canReadPage(page, can));
}

export const plainText = (text: string) => text.replaceAll('**', '');

/** Articles whose title or steps contain the words; a title hit comes first. */
export function searchArticles(articles: ManualArticle[], query: string): ManualArticle[] {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const has = (text: string | undefined) => Boolean(text && plainText(text).toLowerCase().includes(term));
  const titled = articles.filter((article) => has(article.title));
  const others = articles.filter(
    (article) =>
      !titled.includes(article) &&
      (has(article.intro) ||
        has(article.result) ||
        article.steps?.some((step) => has(step.text)) ||
        article.fields?.some((field) => has(field.name) || has(field.detail)) ||
        article.problems?.some((problem) => has(problem.message) || has(problem.fix)) ||
        article.requires?.some((need) => has(need.text))),
  );
  return [...titled, ...others];
}

export const articlesOn = (articles: ManualArticle[], pageKey: string) =>
  articles.filter((article) => article.page === pageKey || article.alsoOn?.includes(pageKey));

export const pageTitle = (article: ManualArticle) =>
  article.page === OVERVIEW_PAGE ? 'เริ่มต้น' : (guidePage(article.page)?.title ?? '');

/** The manual's own order: overview first, then each guide page; empty groups are left out. */
export function articleGroups(articles: ManualArticle[]): { key: string; title: string; articles: ManualArticle[] }[] {
  return [{ key: OVERVIEW_PAGE, title: 'เริ่มต้น' }, ...GUIDE_PAGES]
    .map(({ key, title }) => ({ key, title, articles: articles.filter((article) => article.page === key) }))
    .filter((group) => group.articles.length > 0);
}
