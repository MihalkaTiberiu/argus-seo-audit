import type { DifficultyEstimate, SerpResult, SerpSnapshot } from '../shared/types';

const STRONG = new Set([
  'wikipedia.org',
  'amazon.com',
  'youtube.com',
  'reddit.com',
  'facebook.com',
  'instagram.com',
  'pinterest.com',
  'linkedin.com',
  'britannica.com',
  'nytimes.com',
  'forbes.com',
  'healthline.com',
  'webmd.com',
  'mayoclinic.org',
  'etsy.com',
  'ebay.com',
  'walmart.com',
  'target.com',
  'bbc.com',
  'bbc.co.uk',
  'theguardian.com',
  'quora.com',
  'medium.com',
  'fandom.com',
  'wiktionary.org',
]);

function strong(domain: string): boolean {
  const d = domain.replace(/^www\./, '');
  if (STRONG.has(d)) return true;
  return [...STRONG].some((s) => d === s || d.endsWith('.' + s));
}

export function estimateDifficulty(snapshot: SerpSnapshot, yourHost: string): DifficultyEstimate {
  const results = snapshot.results.slice(0, 10);
  if (results.length < 3) {
    return {
      keyword: snapshot.keyword,
      score: null,
      band: 'unknown',
      reasons: [snapshot.error || 'Not enough public results to estimate difficulty.'],
      source: snapshot.source,
      estimate: true,
      youAppear: false,
    };
  }
  const reasons: string[] = [];
  let score = 28;
  const strongHits = results.filter((r) => strong(r.domain));
  score += Math.min(40, strongHits.length * 10);
  if (strongHits.length) reasons.push(`${strongHits.length} of the top results are large, established domains (${strongHits.slice(0, 3).map((r) => r.domain).join(', ')}).`);
  const homes = results.filter((r) => r.pageType === 'home').length;
  if (homes >= 3) {
    score += 8;
    reasons.push(`${homes} results are homepages, which usually means the query is competitive.`);
  }
  const forums = results.filter((r) => r.pageType === 'forum').length;
  if (forums) {
    score -= forums * 4;
    reasons.push(`${forums} result${forums > 1 ? 's are' : ' is'} a forum or discussion, which often leaves room for a clear guide.`);
  }
  const articles = results.filter((r) => r.pageType === 'article').length;
  if (articles >= 6) reasons.push('Most results are articles, so a specific, well-structured page can compete.');
  const domains = new Set(results.map((r) => r.domain));
  if (domains.size <= 4) {
    score += 6;
    reasons.push('A small set of domains occupies the results.');
  }
  const youAppear = results.some((r) => r.domain === yourHost || r.domain.endsWith('.' + yourHost));
  if (youAppear) {
    score -= 8;
    reasons.push('Your domain already appears in this result set.');
  }
  score = Math.max(5, Math.min(95, Math.round(score)));
  const band = score < 40 ? 'easier' : score < 65 ? 'mixed' : 'harder';
  if (!reasons.length) reasons.push('Estimate based on the mix of domains and page types in the public results.');
  reasons.push('This is an estimate from the result page, not a search-volume or keyword-difficulty product.');
  return { keyword: snapshot.keyword, score, band, reasons, source: snapshot.source, estimate: true, youAppear };
}

export const SERP_PLATFORMS = new Set([
  'wikipedia.org', 'wiktionary.org', 'reddit.com', 'youtube.com', 'youtu.be', 'pinterest.com', 'amazon.com', 'quora.com', 'facebook.com', 'instagram.com', 'tiktok.com', 'linkedin.com',
]);

export function competitorHints(snapshots: SerpSnapshot[], yourHost: string): { domain: string; appearances: number; sampleUrls: string[] }[] {
  const skip = new Set(['bing.com', 'google.com', 'duckduckgo.com', 'microsoft.com', 'startpage.com', 'mojeek.com', yourHost, ...SERP_PLATFORMS]);
  const map = new Map<string, { appearances: number; sampleUrls: string[] }>();
  for (const snap of snapshots) {
    const seen = new Set<string>();
    for (const r of snap.results) {
      if (!r.domain || skip.has(r.domain) || seen.has(r.domain)) continue;
      seen.add(r.domain);
      const row = map.get(r.domain) ?? { appearances: 0, sampleUrls: [] };
      row.appearances += 1;
      if (row.sampleUrls.length < 3) row.sampleUrls.push(r.url);
      map.set(r.domain, row);
    }
  }
  return [...map.entries()]
    .map(([domain, row]) => ({ domain, ...row }))
    .sort((a, b) => b.appearances - a.appearances)
    .slice(0, 8);
}

export function resultDomains(results: SerpResult[]): string[] {
  return [...new Set(results.map((r) => r.domain))];
}
