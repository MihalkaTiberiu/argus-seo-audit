import { parse } from 'node-html-parser';
import type { BacklinkReport, CrawledPage, MentionPage } from '../shared/types';
import { absUrl, domainOf } from './url';
import { parseBing } from './serp';

export interface FoundLink {
  href: string;
  anchor: string;
  rel: string;
}

export function linksToHost(html: string, pageUrl: string, host: string): FoundLink[] {
  const root = parse(html);
  const out: FoundLink[] = [];
  for (const anchor of root.querySelectorAll('a[href]')) {
    const href = absUrl(anchor.getAttribute('href') || '', pageUrl);
    if (!href) continue;
    const domain = domainOf(href);
    if (domain !== host && !domain.endsWith(`.${host}`)) continue;
    const rel = (anchor.getAttribute('rel') || '').toLowerCase();
    out.push({
      href,
      anchor: anchor.text.replace(/\s+/g, ' ').trim().slice(0, 160),
      rel: rel || 'follow',
    });
  }
  return out;
}

export async function commonCrawlCoverage(
  host: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<BacklinkReport['commonCrawl']> {
  try {
    const infoRes = await fetchImpl('https://index.commoncrawl.org/collinfo.json', { signal });
    if (!infoRes.ok) return { index: null, capturedUrls: 0, sample: [], error: `Common Crawl index list returned ${infoRes.status}.` };
    const info = (await infoRes.json()) as { id: string; 'cdx-api': string }[];
    const latest = info[0];
    if (!latest?.['cdx-api']) return { index: null, capturedUrls: 0, sample: [], error: 'Common Crawl did not list an index.' };
    const url = `${latest['cdx-api']}?url=${encodeURIComponent(host)}/*&output=json&fl=url,status&filter=status:200&limit=40`;
    const res = await fetchImpl(url, { signal });
    if (!res.ok) return { index: latest.id, capturedUrls: 0, sample: [], error: `Common Crawl CDX returned ${res.status}.` };
    const text = await res.text();
    if (text.includes('Gateway Time-out') || text.trim().startsWith('<')) {
      return { index: latest.id, capturedUrls: 0, sample: [], error: 'Common Crawl timed out. This source is often slow.' };
    }
    const sample: string[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line) as { url?: string };
        if (row.url) sample.push(row.url);
      } catch {
        /* skip malformed line */
      }
    }
    return { index: latest.id, capturedUrls: sample.length, sample: sample.slice(0, 15) };
  } catch (err) {
    return { index: null, capturedUrls: 0, sample: [], error: err instanceof Error ? err.message : 'Common Crawl failed.' };
  }
}

export async function findMentions(
  host: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<{ query: string; source: string; pages: MentionPage[]; error?: string }> {
  const query = `"${host}" -site:${host}`;
  try {
    const res = await fetchImpl(`https://www.bing.com/search?q=${encodeURIComponent(query)}&count=10`, {
      signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        accept: 'text/html',
      },
    });
    const parsed = parseBing(await res.text(), query);
    const pages: MentionPage[] = parsed.results
      .filter((r) => r.domain && r.domain !== host && !r.domain.endsWith('.' + host))
      .map((r) => ({ url: r.url, title: r.title, domain: r.domain, verified: false }));
    return { query, source: 'bing', pages, error: pages.length ? undefined : parsed.error };
  } catch (err) {
    return { query, source: 'bing', pages: [], error: err instanceof Error ? err.message : 'Mention search failed.' };
  }
}

export async function verifyMentions(
  pages: MentionPage[],
  host: string,
  fetchImpl: typeof fetch,
  sleep: (ms: number) => Promise<void>,
  signal?: AbortSignal,
  competitorDomains: string[] = [],
): Promise<{ backlinks: MentionPage[]; mentions: BacklinkReport['brandMentions'] }> {
  const competitors = new Set(competitorDomains.map((domain) => domain.replace(/^www\./, '')));
  const backlinks: MentionPage[] = [];
  const mentions: BacklinkReport['brandMentions'] = [];
  const checkedAt = new Date().toISOString();
  for (const page of pages.slice(0, 8)) {
    if (signal?.aborted) break;
    if (competitors.has(page.domain)) continue;
    try {
      await sleep(800);
      const res = await fetchImpl(page.url, {
        signal,
        headers: { 'user-agent': 'ArgusBot/1.0 (personal SEO audit)', accept: 'text/html' },
        redirect: 'follow',
      });
      if (!res.ok) continue;
      const html = (await res.text()).slice(0, 400_000);
      const links = linksToHost(html, page.url, host);
      if (links.length) {
        const link = links[0];
        backlinks.push({ ...page, verified: true, anchor: link.anchor, rel: link.rel, checkedAt });
        continue;
      }
      if (html.toLowerCase().includes(host.toLowerCase())) {
        mentions.push({ url: page.url, title: page.title, domain: page.domain, checkedAt });
      }
    } catch {
      /* an unread page is not a backlink */
    }
  }
  return { backlinks, mentions };
}

export function outboundDomains(pages: CrawledPage[]): { domain: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const domain of page.citationDomains) counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
}

export function toBacklinkReport(
  cc: BacklinkReport['commonCrawl'],
  mentions: { query: string; source: string; pages: MentionPage[]; error?: string },
  outbound: { domain: string; count: number }[],
  brandMentions: BacklinkReport['brandMentions'] = [],
  linkOpportunities: BacklinkReport['linkOpportunities'] = [],
): BacklinkReport {
  const verified = mentions.pages.filter((page) => page.verified && page.anchor !== undefined);
  return {
    partial: true,
    commonCrawl: cc,
    mentions: { ...mentions, pages: verified },
    referringDomains: verified.map((page) => ({
      domain: page.domain,
      verified: true,
      exampleUrl: page.url,
      anchor: page.anchor,
      rel: page.rel,
      checkedAt: page.checkedAt,
    })),
    brandMentions,
    linkOpportunities,
    outbound,
    notes: [
      'A backlink is listed only after Argus fetched the page and found an <a href> to your domain. The anchor, rel, and check time are stored with it.',
      'Brand mentions without a link are outreach ideas. Competitor sites that merely rank for the brand name are left out.',
      'Common Crawl lists captured URLs of your own site. It is not a reverse-link index. Wayback CDX and OpenLinkProfiler are best-effort and may return nothing.',
      'Relative demand and difficulty figures elsewhere in the report are estimates, not search volumes.',
    ],
  };
}

export function hostFromUrl(url: string): string {
  return domainOf(url);
}
