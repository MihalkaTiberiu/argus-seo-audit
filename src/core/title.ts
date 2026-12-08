import type { CrawledPage } from '../shared/types';

/** Approximate Arial at 20px, in pixels. Tuned so a normal 65-character title stays under 600. */
export function titlePixelWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (ch === ' ') width += 5;
    else if ('iljI.,:;|!\'`'.includes(ch)) width += 5;
    else if ('frt'.includes(ch)) width += 7;
    else if ('mwMW'.includes(ch)) width += 15;
    else if (ch >= 'A' && ch <= 'Z') width += 12;
    else width += 9;
  }
  return width;
}

export function titleIsTruncated(text: string): boolean {
  if (!text) return false;
  return text.length >= 70 || titlePixelWidth(text) > 600;
}

export function detectBrand(pages: CrawledPage[], fallback: string): string {
  const tally = new Map<string, number>();
  const add = (value?: string) => {
    const text = (value || '').replace(/\s+/g, ' ').trim();
    if (text.length < 2 || text.length > 40) return;
    tally.set(text, (tally.get(text) || 0) + 1);
  };
  for (const page of pages) {
    for (const name of page.brandNames || []) add(name);
    const parts = page.title.split(/\s*[|–—]\s*/);
    if (parts.length > 1) add(parts[parts.length - 1]);
  }
  let best = fallback.trim();
  let count = 0;
  for (const [name, n] of tally) {
    if (n > count) {
      best = name;
      count = n;
    }
  }
  return best;
}

/** A shorter title that keeps the exact brand spelling. Returns null when the current title should stay. */
export function proposeTitle(page: CrawledPage, brand: string): string | null {
  if (!page.title || !titleIsTruncated(page.title)) return null;
  const head = (page.h1s[0] || page.title.split(/\s*[|–—]\s*/)[0] || '').replace(/\s+/g, ' ').trim();
  if (!head) return null;
  let proposed = head;
  if (brand && !proposed.includes(brand)) proposed = `${head} | ${brand}`;
  if (brand && !proposed.includes(brand)) return null;
  if (titlePixelWidth(proposed) >= titlePixelWidth(page.title)) return null;
  if (titleIsTruncated(proposed) && titlePixelWidth(proposed) > titlePixelWidth(page.title) - 40) return null;
  const loose = brand.replace(/-/g, ' ');
  if (brand.includes('-') && proposed.includes(loose) && !proposed.includes(brand)) return null;
  return proposed;
}
