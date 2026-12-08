import type { Issue, PageSummary } from '../shared/types';

const PENALTY: Record<string, number> = {
  http_error: 45,
  http_not_found: 35,
  not_https: 15,
  mixed_content: 12,
  missing_title: 14,
  title_length: 6,
  duplicate_title: 8,
  missing_meta: 8,
  meta_length: 4,
  duplicate_meta: 5,
  missing_h1: 8,
  multiple_h1: 5,
  heading_skip: 4,
  thin_content: 10,
  empty_content: 20,
  duplicate_content: 12,
  missing_canonical: 5,
  canonical_mismatch: 4,
  hreflang_invalid: 4,
  hreflang_missing_self: 4,
  missing_viewport: 6,
  jsonld_invalid: 8,
  missing_alt: 3,
  missing_alt_many: 6,
  blocked_by_security: 4,
  image_large: 6,
  missing_og: 4,
  broken_internal_link: 8,
  noindex_home: 30,
  redirect_chain: 6,
  redirect_loop: 20,
};

export function technicalScoreFor(url: string, codes: string[]): number {
  let score = 100;
  const seen = new Set<string>();
  for (const code of codes) {
    if (seen.has(code)) continue;
    seen.add(code);
    score -= PENALTY[code] ?? 0;
  }
  if (url) score = score;
  return Math.max(0, Math.min(100, score));
}

export function codesForUrl(url: string, issues: Issue[]): string[] {
  return issues.filter((i) => i.urls.includes(url) && i.severity !== 'info').map((i) => i.code);
}

export function siteTechnical(pages: PageSummary[], issues: Issue[]): number {
  const indexable = pages.filter((p) => p.indexable && p.status === 200);
  const pool = indexable.length ? indexable : pages.filter((p) => p.status === 200);
  if (!pool.length) return 0;
  let avg = pool.reduce((s, p) => s + p.technicalScore, 0) / pool.length;
  if (issues.some((i) => i.code === 'missing_robots')) avg -= 4;
  if (issues.some((i) => i.code === 'missing_sitemap')) avg -= 6;
  const orphans = issues.find((i) => i.code === 'orphan_page');
  if (orphans) avg -= Math.min(10, orphans.urls.length);
  const deep = pages.filter((p) => (p.depth ?? 0) >= 4).length;
  if (pool.length && deep / pool.length > 0.3) avg -= 6;
  return Math.max(0, Math.min(100, Math.round(avg)));
}
