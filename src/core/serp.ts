import type { SerpResult, SerpSnapshot } from '../shared/types';
import { domainOf } from './url';

function decodeBing(href: string): string {
  try {
    const u = new URL(href, 'https://www.bing.com');
    const param = u.searchParams.get('u');
    if (param?.startsWith('a1')) {
      const decoded = Buffer.from(param.slice(2), 'base64').toString('utf8');
      if (decoded.startsWith('http')) return decoded;
    }
  } catch {
    /* keep original */
  }
  return href;
}

function pageType(url: string): SerpResult['pageType'] {
  try {
    const u = new URL(url);
    const path = u.pathname.toLowerCase();
    if (path === '/' || path === '') return 'home';
    if (/\/(category|tag|topics|collections)\b/.test(path)) return 'category';
    if (/reddit\.com|forum|\/thread|discuss/.test(u.hostname + path)) return 'forum';
    if (/youtube\.com|vimeo\.com|youtu\.be/.test(u.hostname)) return 'video';
    if (/\/(blog|article|guides?|news|20\d\d)\b/.test(path) || path.split('/').filter(Boolean).length >= 2) return 'article';
    return 'other';
  } catch {
    return 'other';
  }
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

export function parseBing(html: string, keyword: string): SerpSnapshot {
  if (/captcha|verify you are human/i.test(html) && !html.includes('b_algo')) {
    return { keyword, source: 'bing', results: [], related: [], paa: [], error: 'Bing asked for a human check.' };
  }
  const results: SerpResult[] = [];
  const re = /<h2[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && results.length < 10) {
    const hrefMatch = m[1].match(/href="([^"]+)"/i);
    if (!hrefMatch) continue;
    const href = decodeBing(hrefMatch[1].replace(/&amp;/g, '&'));
    if (!href.startsWith('http')) continue;
    if (/bing\.com\/(ck|search|images)/.test(href) || domainOf(href) === 'bing.com') continue;
    const title = stripTags(m[2]);
    if (!title) continue;
    results.push({
      position: results.length + 1,
      url: href.split('?')[0],
      domain: domainOf(href),
      title,
      pageType: pageType(href),
    });
  }
  const related: string[] = [];
  const rel = html.match(/<div[^>]*class="[^"]*b_rs[^"]*"[\s\S]*?<\/div>\s*<\/div>/i);
  if (rel) {
    const links = rel[0].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi);
    for (const link of links) {
      const text = stripTags(link[1]);
      if (text && text.length < 80) related.push(text);
    }
  }
  const paa: string[] = [];
  const qRe = /<(?:div|span)[^>]*(?:df_qntext|related-question)[^>]*>([\s\S]*?)<\/(?:div|span)>/gi;
  while ((m = qRe.exec(html)) && paa.length < 8) {
    const text = stripTags(m[1]);
    if (text.endsWith('?')) paa.push(text);
  }
  if (!results.length) {
    return { keyword, source: 'bing', results: [], related, paa, error: 'Bing returned no parseable results.' };
  }
  return { keyword, source: 'bing', results, related, paa };
}

export function parseDuckDuckGo(html: string, keyword: string): SerpSnapshot {
  if (/anomaly\.js|anubis_challenge/i.test(html) || !html.includes('result__a')) {
    return {
      keyword,
      source: 'duckduckgo',
      results: [],
      related: [],
      paa: [],
      error: 'DuckDuckGo returned a browser check instead of results.',
    };
  }
  const results: SerpResult[] = [];
  const re = /<a\b([^>]*class="[^"]*result__a[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && results.length < 10) {
    const hrefMatch = m[1].match(/href="([^"]+)"/i);
    if (!hrefMatch) continue;
    let href = hrefMatch[1].replace(/&amp;/g, '&');
    try {
      const u = new URL(href, 'https://duckduckgo.com');
      const uddg = u.searchParams.get('uddg');
      if (uddg) href = uddg;
    } catch {
      /* keep */
    }
    if (!href.startsWith('http')) continue;
    const title = stripTags(m[2]);
    results.push({ position: results.length + 1, url: href, domain: domainOf(href), title, pageType: pageType(href) });
  }
  return { keyword, source: 'duckduckgo', results, related: [], paa: [] };
}

export function parseStartpage(html: string, keyword: string): SerpSnapshot {
  if (/anubis_challenge/i.test(html)) {
    return { keyword, source: 'startpage', results: [], related: [], paa: [], error: 'Startpage returned a browser check instead of results.' };
  }
  const results: SerpResult[] = [];
  const re = /<a\b([^>]*class="[^"]*w-gl__result-title[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && results.length < 10) {
    const hrefMatch = m[1].match(/href="([^"]+)"/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1].replace(/&amp;/g, '&');
    if (!href.startsWith('http')) continue;
    results.push({
      position: results.length + 1,
      url: href,
      domain: domainOf(href),
      title: stripTags(m[2]),
      pageType: pageType(href),
    });
  }
  if (!results.length) return { keyword, source: 'startpage', results: [], related: [], paa: [], error: 'Startpage returned no parseable results.' };
  return { keyword, source: 'startpage', results, related: [], paa: [] };
}

export function parseMojeek(html: string, keyword: string): SerpSnapshot {
  const results: SerpResult[] = [];
  const re = /<a\b([^>]*class="[^"]*\btitle\b[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) && results.length < 10) {
    const hrefMatch = match[1].match(/href="(https?:\/\/[^"]+)"/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1].replace(/&amp;/g, '&');
    if (domainOf(href) === 'mojeek.com') continue;
    results.push({ position: results.length + 1, url: href, domain: domainOf(href), title: stripTags(match[2]), pageType: pageType(href) });
  }
  if (!results.length) return { keyword, source: 'mojeek', results: [], related: [], paa: [], error: 'Mojeek returned no parseable results.' };
  return { keyword, source: 'mojeek', results, related: [], paa: [] };
}

export function parseGoogleSerp(html: string, keyword: string): SerpSnapshot {
  const paa: string[] = [];
  const related: string[] = [];
  const qRe = /data-q="([^"]+\?)"/gi;
  let m: RegExpExecArray | null;
  while ((m = qRe.exec(html)) && paa.length < 8) paa.push(m[1]);
  if (!html.includes('class="g"') && !paa.length) {
    return { keyword, source: 'google', results: [], related, paa, error: 'Google returned a script shell, not a result list.' };
  }
  return { keyword, source: 'google', results: [], related, paa, error: paa.length ? undefined : 'Google did not include a result list Argus could read.' };
}

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchSerp(
  keyword: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<SerpSnapshot> {
  const q = encodeURIComponent(keyword);
  const attempts: { source: SerpSnapshot['source']; url: string; parse: (html: string) => SerpSnapshot; init?: RequestInit }[] = [
    { source: 'bing', url: `https://www.bing.com/search?q=${q}&count=10&setlang=en`, parse: (h) => parseBing(h, keyword) },
    {
      source: 'duckduckgo',
      url: 'https://html.duckduckgo.com/html/',
      parse: (h) => parseDuckDuckGo(h, keyword),
      init: { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `q=${q}&kl=us-en` },
    },
    { source: 'startpage', url: `https://www.startpage.com/sp/search?query=${q}&cat=web&language=english`, parse: (h) => parseStartpage(h, keyword) },
    { source: 'mojeek', url: `https://www.mojeek.com/search?q=${q}`, parse: (h) => parseMojeek(h, keyword) },
  ];
  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const res = await fetchImpl(attempt.url, {
        ...attempt.init,
        redirect: 'follow',
        signal,
        headers: {
          'user-agent': BROWSER,
          accept: 'text/html',
          'accept-language': 'en-US,en;q=0.9',
          ...(attempt.init?.headers || {}),
        },
      });
      const html = await res.text();
      const parsed = attempt.parse(html);
      if (parsed.results.length >= 3) return parsed;
      if (parsed.paa.length) return parsed;
      errors.push(parsed.error || `${attempt.source} had too few results`);
    } catch (err) {
      errors.push(`${attempt.source}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }
  try {
    const res = await fetchImpl(`https://www.google.com/search?q=${q}&hl=en&gl=us&num=10`, {
      headers: { 'user-agent': BROWSER, accept: 'text/html', 'accept-language': 'en' },
      signal,
    });
    const parsed = parseGoogleSerp(await res.text(), keyword);
    if (parsed.paa.length) return parsed;
    errors.push(parsed.error || 'google empty');
  } catch (err) {
    errors.push(`google: ${err instanceof Error ? err.message : 'failed'}`);
  }
  return { keyword, source: 'none', results: [], related: [], paa: [], error: errors.join(' · ') };
}
