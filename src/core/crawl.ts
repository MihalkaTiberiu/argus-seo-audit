import type { CrawledPage } from '../shared/types';
import { parseHtml } from './html';
import { crawlDelayMs, isAllowed, parseRobots, type RobotsRules } from './robots';
import { isSecurityResponse } from './security';
import { hostAllowed, hostKey, isFileUrl, isHtmlContentType, looksLikeHtmlPath, normalizeUrl, originOf, resolveHop, sameSite, shouldSkipPath } from './url';

export interface CrawlOptions {
  startUrl: string;
  maxPages: number;
  delayMs: number;
  userAgent: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
  onPage?: (page: CrawledPage, index: number) => void;
  sitemapLimit?: number;
}

export interface CrawlResult {
  pages: CrawledPage[];
  robots: RobotsRules | null;
  robotsUrl: string;
  sitemapUrls: string[];
  sitemapFound: boolean;
  llms: { url: string; found: boolean; body: string };
  blocked: { url: string; reason: string }[];
  linkedFiles: { url: string; contentType: string; linkedFrom: string[] }[];
  errors: string[];
}

const UA_FALLBACK = 'ArgusBot/1.0 (personal SEO audit; respects robots.txt)';

async function readLimited(res: Response, limit = 1_500_000): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > limit) {
      chunks.push(value.slice(0, Math.max(0, value.byteLength - (total - limit))));
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

function header(res: Response, name: string): string {
  return res.headers.get(name) || '';
}

async function fetchManual(
  url: string,
  fetchImpl: typeof fetch,
  userAgent: string,
  signal?: AbortSignal,
): Promise<{ chain: { url: string; status: number }[]; res: Response | null; finalUrl: string; error?: string }> {
  const chain: { url: string; status: number }[] = [];
  let current = resolveHop(url) || url;
  const seen = new Set<string>();
  let redirects = 0;
  while (redirects <= 5) {
    if (seen.has(current)) {
      chain.push({ url: current, status: 0 });
      return { chain, res: null, finalUrl: current, error: 'redirect loop' };
    }
    seen.add(current);
    let res: Response;
    try {
      res = await fetchImpl(current, {
        redirect: 'manual',
        headers: { 'user-agent': userAgent, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' },
        signal,
      });
    } catch (err) {
      return { chain, res: null, finalUrl: current, error: err instanceof Error ? err.message : 'fetch failed' };
    }
    chain.push({ url: current, status: res.status });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return { chain, res, finalUrl: current };
      const next = resolveHop(loc, current);
      if (!next) return { chain, res, finalUrl: current };
      redirects += 1;
      if (redirects > 5) return { chain, res: null, finalUrl: current, error: 'too many redirects' };
      current = next;
      continue;
    }
    return { chain, res, finalUrl: current };
  }
  return { chain, res: null, finalUrl: current, error: 'too many redirects' };
}

function extractLocs(xml: string): string[] {
  const out: string[] = [];
  const re = /<loc>\s*([^<]+)\s*<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1].trim());
  return out;
}

export async function crawl(opts: CrawlOptions): Promise<CrawlResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const userAgent = opts.userAgent || UA_FALLBACK;
  const start = normalizeUrl(opts.startUrl);
  if (!start) throw new Error('The start URL is not a valid http(s) address.');
  const startHost = new URL(start).hostname;
  if (!hostAllowed(startHost, startHost)) throw new Error('Argus will not crawl that host.');

  const errors: string[] = [];
  const blocked: { url: string; reason: string }[] = [];
  const linked = new Map<string, { contentType: string; from: Set<string> }>();
  const recordFile = (fileUrl: string, contentType: string, from?: string) => {
    const row = linked.get(fileUrl) || { contentType, from: new Set<string>() };
    if (contentType) row.contentType = contentType;
    if (from) row.from.add(from);
    linked.set(fileUrl, row);
  };
  const origin = originOf(start);

  let lastFetch = 0;
  let rateMs = opts.delayMs;
  const pace = async () => {
    const wait = Math.max(0, rateMs - (Date.now() - lastFetch));
    if (wait > 0 && lastFetch > 0) await sleep(wait);
    lastFetch = Date.now();
  };
  const slowDown = async () => {
    rateMs = Math.min(8000, Math.max(rateMs, opts.delayMs, 400) * 2);
    await sleep(rateMs);
    lastFetch = Date.now();
  };

  let robots: RobotsRules | null = null;
  const robotsUrl = origin + '/robots.txt';
  try {
    await pace();
    const robotsRes = await fetchImpl(robotsUrl, { headers: { 'user-agent': userAgent }, signal: opts.signal, redirect: 'follow' });
    if (robotsRes.ok) {
      const text = await readLimited(robotsRes, 500_000);
      if (!text.trim().startsWith('<')) robots = parseRobots(text);
    }
  } catch (err) {
    errors.push(`robots.txt: ${err instanceof Error ? err.message : 'failed'}`);
  }
  const delayFromRobots = crawlDelayMs(robots, userAgent);
  if (delayFromRobots != null) rateMs = Math.max(rateMs, delayFromRobots);

  const sitemapUrls: string[] = [];
  const sitemapSeeds = new Set<string>(robots?.sitemaps ?? []);
  for (const path of ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml']) sitemapSeeds.add(origin + path);
  const seenMaps = new Set<string>();
  let sitemapFound = false;
  const queueMaps = [...sitemapSeeds];
  while (queueMaps.length && seenMaps.size < 8 && sitemapUrls.length < (opts.sitemapLimit ?? 2000)) {
    const mapUrl = queueMaps.shift()!;
    if (seenMaps.has(mapUrl)) continue;
    seenMaps.add(mapUrl);
    try {
      await pace();
      const res = await fetchImpl(mapUrl, { headers: { 'user-agent': userAgent }, signal: opts.signal, redirect: 'follow' });
      if (!res.ok) continue;
      const xml = await readLimited(res, 2_000_000);
      if (!xml.includes('<loc')) continue;
      sitemapFound = true;
      const locs = extractLocs(xml);
      const nested = locs.filter((u) => /sitemap/i.test(u) && u.endsWith('.xml'));
      const pages = locs.filter((u) => !nested.includes(u));
      for (const n of nested) if (!seenMaps.has(n)) queueMaps.push(n);
      for (const p of pages) {
        const n = normalizeUrl(p);
        if (n && sameSite(n, start) && sitemapUrls.length < (opts.sitemapLimit ?? 2000)) sitemapUrls.push(n);
      }
    } catch {
      /* a missing sitemap is normal */
    }
  }

  let llms = { url: origin + '/llms.txt', found: false, body: '' };
  try {
    await pace();
    const res = await fetchImpl(llms.url, { headers: { 'user-agent': userAgent }, signal: opts.signal, redirect: 'follow' });
    if (res.ok) {
      const body = (await readLimited(res, 200_000)).trim();
      const type = header(res, 'content-type');
      if (body && !type.includes('text/html')) llms = { url: llms.url, found: true, body: body.slice(0, 4000) };
    }
  } catch {
    /* optional file */
  }

  const pages: CrawledPage[] = [];
  const seen = new Set<string>();
  const queue: { url: string; depth: number | null; fromSitemap: boolean }[] = [{ url: start, depth: 0, fromSitemap: false }];
  const queryVariants = new Map<string, number>();
  const inlinkFrom = new Map<string, number>();

  const consider = (raw: string, depth: number | null, fromSitemap: boolean, fromUrl?: string) => {
    const url = normalizeUrl(raw);
    if (!url || seen.has(url) || queue.some((q) => q.url === url)) return;
    if (isFileUrl(url)) {
      recordFile(url, '', fromUrl);
      return;
    }
    if (!sameSite(url, start)) return;
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      return;
    }
    if (!hostAllowed(host, startHost)) return;
    if (!looksLikeHtmlPath(url) || shouldSkipPath(url)) return;
    const u = new URL(url);
    if (u.search) {
      const key = u.origin + u.pathname;
      const n = queryVariants.get(key) ?? 0;
      if (n >= 4) return;
      queryVariants.set(key, n + 1);
    }
    queue.push({ url, depth, fromSitemap });
  };

  const loadDocument = async (url: string, depth: number | null, fromSitemap: boolean): Promise<CrawledPage | null> => {
    await pace();
    let fetched = await fetchManual(url, fetchImpl, userAgent, opts.signal);
    if (fetched.error && !fetched.res) return failedPage(url, 0, fetched.chain, depth, fromSitemap, fetched.error);
    if (!fetched.res) return null;
    const readable = (res: Response, sample = '') => {
      if (res.status !== 200) return false;
      const type = header(res, 'content-type');
      if (isHtmlContentType(type)) return true;
      if (type && !/text\/plain|octet-stream/i.test(type)) return false;
      const start = sample.trimStart().slice(0, 300).toLowerCase();
      return start.startsWith('<!doctype html') || start.startsWith('<html');
    };
    let body = '';
    if (fetched.res.status === 403 || fetched.res.status === 429 || fetched.res.status === 200) body = await readLimited(fetched.res);
    if (isSecurityResponse(fetched.res.status, body)) {
      errors.push(`Slowing the crawl after a security response from ${url}. The new pause is ${Math.min(8000, Math.max(rateMs, opts.delayMs, 400) * 2)} ms.`);
      await slowDown();
      fetched = await fetchManual(url, fetchImpl, userAgent, opts.signal);
      body = '';
      if (fetched.res && (fetched.res.status === 200 || fetched.res.status === 403 || fetched.res.status === 429)) body = await readLimited(fetched.res);
      if (!fetched.res || isSecurityResponse(fetched.res.status, body)) {
        const status = fetched.res?.status === 429 ? 429 : 403;
        const blockedPage = failedPage(fetched.finalUrl || url, status, fetched.chain, depth, fromSitemap, 'security');
        blockedPage.securityBlock = true;
        return blockedPage;
      }
    }
    const res = fetched.res;
    if (!res) return failedPage(url, 0, fetched.chain, depth, fromSitemap, fetched.error || 'fetch failed');
    const type = header(res, 'content-type');
    const xRobots = header(res, 'x-robots-tag');
    const isHtml = readable(res, body);
    if (res.status === 200 && !isHtml) {
      recordFile(fetched.finalUrl, type || 'unknown', url);
      return null;
    }
    const parsed = isHtml ? parseHtml(body, fetched.finalUrl) : parseHtml('<html></html>', fetched.finalUrl);
    if (/noindex/i.test(xRobots)) parsed.indexable = false;
    if (fetched.finalUrl !== url) seen.add(fetched.finalUrl);
    return {
      ...parsed,
      url: fetched.finalUrl,
      status: res.status,
      contentType: type,
      redirectChain: fetched.chain,
      depth,
      fromSitemap,
      inlinks: 0,
      imageByteFlags: [],
      xRobots,
      securityBlock: false,
    };
  };

  while (queue.length && pages.length < opts.maxPages) {
    if (opts.signal?.aborted) break;
    const item = queue.shift()!;
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    if (robots && !isAllowed(robots, userAgent, item.url)) {
      blocked.push({ url: item.url, reason: 'robots.txt' });
      continue;
    }
    const page = await loadDocument(item.url, item.depth, item.fromSitemap);
    if (!page) continue;
    pages.push(page);
    opts.onPage?.(page, pages.length);
    if (page.status === 200 && !page.securityBlock && sameSite(page.url, start)) {
      for (const link of page.internalLinks) {
        inlinkFrom.set(link, (inlinkFrom.get(link) ?? 0) + 1);
        if (pages.length + queue.length < opts.maxPages * 3) {
          consider(link, item.depth == null ? null : item.depth + 1, false, page.url);
        }
      }
    }
  }

  if (pages.length < opts.maxPages) {
    for (const u of sitemapUrls) {
      if (pages.length >= opts.maxPages) break;
      if (!seen.has(u)) consider(u, null, true);
    }
    while (queue.length && pages.length < opts.maxPages) {
      if (opts.signal?.aborted) break;
      const item = queue.shift()!;
      if (seen.has(item.url)) continue;
      if (!item.fromSitemap) continue;
      seen.add(item.url);
      if (robots && !isAllowed(robots, userAgent, item.url)) {
        blocked.push({ url: item.url, reason: 'robots.txt' });
        continue;
      }
      const page = await loadDocument(item.url, null, true);
      if (!page) continue;
      pages.push(page);
      opts.onPage?.(page, pages.length);
    }
  }

  for (const page of pages) {
    const keys = new Set([page.url, ...page.redirectChain.map((h) => h.url)]);
    let n = 0;
    for (const key of keys) n += inlinkFrom.get(key) ?? 0;
    page.inlinks = n;
  }

  await sampleImageSizes(pages, fetchImpl, userAgent, sleep, opts.delayMs, opts.signal);

  return {
    pages,
    robots,
    robotsUrl,
    sitemapUrls: [...new Set(sitemapUrls)],
    sitemapFound,
    llms,
    blocked,
    linkedFiles: [...linked.entries()].map(([fileUrl, row]) => ({ url: fileUrl, contentType: row.contentType, linkedFrom: [...row.from] })),
    errors,
  };
}

async function sampleImageSizes(
  pages: CrawledPage[],
  fetchImpl: typeof fetch,
  userAgent: string,
  sleep: (ms: number) => Promise<void>,
  delayMs: number,
  signal?: AbortSignal,
) {
  const srcs: string[] = [];
  for (const page of pages) {
    for (const img of page.images) {
      if (srcs.length >= 12) break;
      if (img.src.startsWith('http') && !srcs.includes(img.src)) srcs.push(img.src);
    }
  }
  for (const src of srcs) {
    if (signal?.aborted) return;
    try {
      await sleep(Math.min(delayMs, 400));
      const res = await fetchImpl(src, { method: 'HEAD', headers: { 'user-agent': userAgent }, signal, redirect: 'follow' });
      const len = Number(res.headers.get('content-length') || 0);
      if (len > 300_000) {
        const owner = pages.find((p) => p.images.some((i) => i.src === src));
        owner?.imageByteFlags.push({ src, bytes: len });
      }
    } catch {
      /* image hosts often refuse HEAD */
    }
  }
}

function failedPage(
  url: string,
  status: number,
  chain: { url: string; status: number }[],
  depth: number | null,
  fromSitemap: boolean,
  _error: string,
): CrawledPage {
  const parsed = parseHtml('<html></html>', url);
  return {
    ...parsed,
    url,
    status,
    contentType: '',
    redirectChain: chain,
    depth,
    fromSitemap,
    inlinks: 0,
    imageByteFlags: [],
    xRobots: '',
    indexable: false,
  };
}

export function countInlinks(pages: CrawledPage[]): void {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const link of page.internalLinks) counts.set(link, (counts.get(link) ?? 0) + 1);
  }
  for (const page of pages) page.inlinks = counts.get(page.url) ?? page.inlinks;
}
