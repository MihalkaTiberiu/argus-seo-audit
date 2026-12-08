import { parse } from 'node-html-parser';
import type { Platform, SeoPlugin } from '../shared/types';
import { parseHtml } from './html';
import { queriesFromHeadings } from './queries';
import { resolveHop } from './url';

export interface SiteProfile {
  name: string;
  url: string;
  platform: Platform;
  seoPlugin: SeoPlugin;
  sitemap: boolean;
  keywords: string[];
  language: string;
  country: string;
  notes: string[];
}

export function profileFromHtml(html: string, finalUrl: string, robots: string | null): SiteProfile {
  const page = parseHtml(html, finalUrl);
  const root = parse(html);
  const lang = root.querySelector('html')?.getAttribute('lang') || '';
  const region = lang.split('-')[1]?.toUpperCase() || '';
  const siteName =
    metaContent(root, 'og:site_name') ||
    organizationName(html) ||
    page.title.split(/\s*[|–—]\s*/)[0]?.trim() ||
    page.h1s[0] ||
    '';
  const keywords = queriesFromHeadings([page.title, ...page.h1s]).slice(0, 6);
  return {
    name: siteName || 'Site',
    url: finalUrl,
    platform: page.wordpress ? 'wordpress' : 'other',
    seoPlugin: page.seoPlugin,
    sitemap: !!robots && /sitemap\s*:/i.test(robots),
    keywords,
    language: lang,
    country: region,
    notes: [
      page.wordpress ? 'WordPress was detected from the homepage HTML.' : 'No WordPress marker was found on the homepage. You can still set the platform before the audit.',
      page.seoPlugin ? `SEO plugin: ${page.seoPlugin}.` : 'No Yoast, Rank Math, or All in One SEO marker was found on the homepage.',
      keywords.length ? `Seed queries come from the title and H1, split into short phrases. The full title is not used as a query.` : 'No short query could be taken from the title or H1. Add keywords yourself.',
    ],
  };
}

function metaContent(root: ReturnType<typeof parse>, property: string): string {
  return root.querySelector(`meta[property="${property}"]`)?.getAttribute('content')?.trim() || root.querySelector(`meta[name="${property}"]`)?.getAttribute('content')?.trim() || '';
}

function organizationName(html: string): string {
  const match = html.match(/"@type"\s*:\s*"Organization"[\s\S]{0,400}?"name"\s*:\s*"([^"]+)"/i) || html.match(/"name"\s*:\s*"([^"]+)"[\s\S]{0,200}?"@type"\s*:\s*"Organization"/i);
  return match?.[1]?.trim() || '';
}

export async function fetchProfile(url: string, fetchImpl: typeof fetch = fetch): Promise<SiteProfile> {
  const home = await follow(url, fetchImpl);
  if (!home) throw new Error('The site did not respond.');
  let robots: string | null = null;
  try {
    const origin = new URL(home.finalUrl).origin;
    const res = await fetchImpl(origin + '/robots.txt', { redirect: 'follow', headers: { 'user-agent': 'ArgusBot/1.0 (personal SEO audit; respects robots.txt)' } });
    if (res.ok) robots = await res.text();
  } catch {
    robots = null;
  }
  return profileFromHtml(home.body, home.finalUrl, robots);
}

async function follow(url: string, fetchImpl: typeof fetch): Promise<{ finalUrl: string; body: string } | null> {
  let current = resolveHop(url) || url;
  const seen = new Set<string>();
  for (let hop = 0; hop <= 5; hop++) {
    if (seen.has(current)) return null;
    seen.add(current);
    const res = await fetchImpl(current, { redirect: 'manual', headers: { 'user-agent': 'ArgusBot/1.0 (personal SEO audit; respects robots.txt)', accept: 'text/html' } });
    if (res.status >= 300 && res.status < 400) {
      const next = resolveHop(res.headers.get('location') || '', current);
      if (!next) return null;
      current = next;
      continue;
    }
    if (!res.ok) return null;
    return { finalUrl: current, body: await res.text() };
  }
  return null;
}
