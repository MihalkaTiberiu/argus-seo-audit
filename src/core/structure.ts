import type { CrawledPage } from '../shared/types';

export function stripBoilerplate(pages: { url: string; text: string }[]): Map<string, string> {
  const rows = pages.map((page) => ({
    url: page.url,
    parts: page.text.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter((part) => part.length > 40),
  }));
  const freq = new Map<string, number>();
  for (const row of rows) {
    for (const part of new Set(row.parts.map((part) => part.toLowerCase()))) freq.set(part, (freq.get(part) || 0) + 1);
  }
  const threshold = Math.max(2, Math.ceil(pages.length * 0.6));
  const common = new Set([...freq.entries()].filter(([, count]) => count >= threshold).map(([part]) => part));
  const out = new Map<string, string>();
  for (const row of rows) out.set(row.url, row.parts.filter((part) => !common.has(part.toLowerCase())).join(' '));
  return out;
}

export function seriesGroups(urls: string[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const url of urls) {
    try {
      const parts = new URL(url).pathname.split('/').filter(Boolean);
      if (parts.length < 2) continue;
      const last = parts[parts.length - 1];
      if (last.length < 2 || last.length > 30) continue;
      const key = parts.slice(0, -1).join('/');
      groups.set(key, [...(groups.get(key) || []), url]);
    } catch {
      /* ignore bad urls */
    }
  }
  return [...groups.values()].filter((group) => group.length >= 3);
}

export function coveredBySeries(urls: string[], series: string[][]): boolean {
  return series.some((group) => urls.length >= 2 && urls.every((url) => group.includes(url)));
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/+$/, '') || '/';
  } catch {
    return '';
  }
}

export function isHierarchical(a: CrawledPage, b: CrawledPage): boolean {
  const pathA = pathOf(a.url);
  const pathB = pathOf(b.url);
  if (pathA !== '/' && pathB.startsWith(pathA + '/')) return true;
  if (pathB !== '/' && pathA.startsWith(pathB + '/')) return true;
  if (a.internalLinks.some((link) => pathOf(link) === pathB) && pathB.startsWith(pathA + '/')) return true;
  if (b.internalLinks.some((link) => pathOf(link) === pathA) && pathA.startsWith(pathB + '/')) return true;
  const titleA = (a.h1s[0] || a.title).toLowerCase();
  const titleB = (b.h1s[0] || b.title).toLowerCase();
  if (titleA && titleB && titleA !== titleB) {
    const longer = titleA.length >= titleB.length ? titleA : titleB;
    const shorter = titleA.length >= titleB.length ? titleB : titleA;
    if (longer.includes(shorter) && longer.length >= shorter.length + 4) return true;
  }
  const crumbs = (page: CrawledPage) => page.schemaTypes.some((type) => type.toLowerCase() === 'breadcrumblist');
  if ((crumbs(a) || crumbs(b)) && (pathB.startsWith(pathA + '/') || pathA.startsWith(pathB + '/'))) return true;
  return false;
}

export function textSimilarity(a: string, b: string): number {
  const left = new Set(a.toLowerCase().split(/\W+/).filter((word) => word.length > 3));
  const right = new Set(b.toLowerCase().split(/\W+/).filter((word) => word.length > 3));
  if (left.size < 8 || right.size < 8) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}
