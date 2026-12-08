import { parse, HTMLElement } from 'node-html-parser';
import type { CrawledPage, JsonLdBlock, SeoPlugin } from '../shared/types';
import { absUrl, domainOf, hostKey } from './url';
import { simhashHex } from './simhash';

const SOCIAL = new Set([
  'facebook.com',
  'instagram.com',
  'twitter.com',
  'x.com',
  'pinterest.com',
  'tiktok.com',
  'youtube.com',
  'linkedin.com',
  't.me',
  'wa.me',
]);

function textOf(el: HTMLElement | null): string {
  if (!el) return '';
  return el.text.replace(/\s+/g, ' ').trim();
}

function typesOf(node: Record<string, unknown>): string[] {
  const t = node['@type'];
  if (Array.isArray(t)) return t.map(String);
  if (typeof t === 'string') return [t];
  return [];
}

function flattenLd(node: unknown, out: Record<string, unknown>[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((n) => flattenLd(n, out));
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj['@graph']) flattenLd(obj['@graph'], out);
  if (obj['@type']) out.push(obj);
}

function validateLd(node: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const types = typesOf(node).map((t) => t.toLowerCase());
  const has = (k: string) => node[k] != null && node[k] !== '';
  if (types.some((t) => t === 'article' || t === 'blogposting' || t === 'newsarticle')) {
    if (!has('headline') && !has('name')) errors.push('Article is missing headline.');
    if (!has('author') && !has('publisher')) errors.push('Article is missing author or publisher.');
  }
  if (types.includes('faqpage')) {
    const main = node.mainEntity;
    if (!Array.isArray(main) || main.length === 0) errors.push('FAQPage is missing mainEntity questions.');
  }
  if (types.includes('howto')) {
    if (!has('name')) errors.push('HowTo is missing name.');
    if (!has('step')) errors.push('HowTo is missing step.');
  }
  if (types.includes('product') && !has('name')) errors.push('Product is missing name.');
  if (types.includes('organization') && !has('name')) errors.push('Organization is missing name.');
  if (types.includes('breadcrumblist') && !has('itemListElement')) errors.push('BreadcrumbList is missing itemListElement.');
  return errors;
}

function parseJsonLd(root: HTMLElement): JsonLdBlock[] {
  const blocks: JsonLdBlock[] = [];
  for (const script of root.querySelectorAll('script')) {
    const type = (script.getAttribute('type') || '').toLowerCase();
    if (!type.includes('ld+json')) continue;
    const raw = script.text.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const nodes: Record<string, unknown>[] = [];
      flattenLd(parsed, nodes);
      if (!nodes.length) {
        blocks.push({ ok: false, types: [], errors: ['JSON-LD parsed but contained no @type.'] });
        continue;
      }
      const errors = nodes.flatMap(validateLd);
      blocks.push({
        ok: errors.length === 0,
        types: [...new Set(nodes.flatMap(typesOf))],
        errors,
      });
    } catch {
      blocks.push({ ok: false, types: [], errors: ['JSON-LD is not valid JSON.'] });
    }
  }
  return blocks;
}

function detectPlugin(html: string, generator: string): SeoPlugin {
  const g = generator.toLowerCase();
  const h = html.toLowerCase();
  if (g.includes('yoast') || h.includes('yoast-schema-graph') || h.includes('yoast seo')) return 'yoast';
  if (g.includes('rank math') || h.includes('rank-math') || h.includes('rank math')) return 'rankmath';
  if (g.includes('all in one seo') || h.includes('aioseo')) return 'aioseo';
  return null;
}

const CHROME = 'nav,footer,aside,header,script,style,noscript,svg,form,iframe,[role="navigation"],[role="banner"],[role="contentinfo"],[role="complementary"],.sidebar,.widget,.menu,.nav,.comments,.comment-respond';

function wordList(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** Main text after nav, footer, and sidebar are removed. A tiny <main> does not hide a long body. */
export function mainText(html: string): { text: string; words: number } {
  const root = parse(html);
  root.querySelectorAll(CHROME).forEach((node) => node.remove());
  const body = root.querySelector('body') || root;
  const bodyText = textOf(body);
  const bodyWords = wordList(bodyText).length;
  const main = root.querySelector('article') || root.querySelector('main') || root.querySelector('[role="main"]');
  if (!main) return { text: bodyText, words: bodyWords };
  const focused = textOf(main);
  const focusedWords = wordList(focused).length;
  if (focusedWords >= 80 && focusedWords >= bodyWords * 0.4) return { text: focused, words: focusedWords };
  if (bodyWords > focusedWords) return { text: bodyText, words: bodyWords };
  return { text: focused, words: focusedWords };
}

function personName(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text || /^https?:/i.test(text)) return '';
    return text;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const name = personName(item);
      if (name) return name;
    }
    return '';
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.name === 'string') return personName(record.name);
  }
  return '';
}

function schemaNames(html: string): string[] {
  const names: string[] = [];
  const root = parse(html);
  for (const script of root.querySelectorAll('script')) {
    if (!(script.getAttribute('type') || '').toLowerCase().includes('ld+json')) continue;
    try {
      const nodes: Record<string, unknown>[] = [];
      flattenLd(JSON.parse(script.text.trim()) as unknown, nodes);
      for (const node of nodes) {
        const types = typesOf(node).map((item) => item.toLowerCase());
        if (types.some((type) => type === 'organization' || type === 'website') && typeof node.name === 'string') names.push(node.name);
      }
    } catch {
      /* invalid JSON-LD is reported separately */
    }
  }
  return names;
}

function authorFromSchema(html: string): string {
  const root = parse(html);
  for (const script of root.querySelectorAll('script')) {
    const type = (script.getAttribute('type') || '').toLowerCase();
    if (!type.includes('ld+json')) continue;
    try {
      const nodes: Record<string, unknown>[] = [];
      flattenLd(JSON.parse(script.text.trim()) as unknown, nodes);
      for (const node of nodes) {
        const named = personName(node.author);
        if (named) return named;
        const types = typesOf(node).map((item) => item.toLowerCase());
        if (types.includes('person')) {
          const name = personName(node);
          if (name) return name;
        }
      }
    } catch {
      /* invalid JSON-LD is reported separately */
    }
  }
  return '';
}

export function parseHtml(html: string, pageUrl: string): Omit<CrawledPage, 'status' | 'contentType' | 'redirectChain' | 'depth' | 'fromSitemap' | 'inlinks' | 'imageByteFlags' | 'xRobots' | 'securityBlock'> {
  const measured = mainText(html);
  const text = measured.text;
  const words = wordList(text);
  const root = parse(html);
  root.querySelectorAll('script,style,noscript,svg').forEach((n) => n.remove());
  const contentRoot = root.querySelector('article') || root.querySelector('main') || root.querySelector('[role="main"]') || root.querySelector('body') || root;

  const title = textOf(root.querySelector('title'));
  const metaDescEl = root.querySelector('meta[name="description"]');
  const metaDescription = (metaDescEl?.getAttribute('content') || '').replace(/\s+/g, ' ').trim();
  const robotsMeta = (root.querySelector('meta[name="robots"]')?.getAttribute('content') || '').toLowerCase();
  const canonicalHref = root.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const canonical = canonicalHref ? absUrl(canonicalHref, pageUrl) || canonicalHref : '';

  const hreflang = root.querySelectorAll('link[rel="alternate"]').map((el) => ({
    lang: el.getAttribute('hreflang') || '',
    href: absUrl(el.getAttribute('href') || '', pageUrl) || el.getAttribute('href') || '',
  })).filter((h) => h.lang);

  const headings = root.querySelectorAll('h1,h2,h3,h4,h5,h6').map((el) => ({
    level: Number(el.tagName.replace(/[^0-9]/g, '')) || 2,
    text: textOf(el),
  })).filter((h) => h.text);

  const images = root.querySelectorAll('img').map((img) => ({
    src: absUrl(img.getAttribute('src') || '', pageUrl) || img.getAttribute('src') || '',
    alt: img.getAttribute('alt') ?? null,
    width: img.getAttribute('width') || '',
    height: img.getAttribute('height') || '',
  })).filter((img) => img.src);

  const jsonld = parseJsonLd(parse(html));
  const schemaTypes = [...new Set(jsonld.flatMap((b) => b.types))];

  const og = (prop: string) => root.querySelector(`meta[property="${prop}"]`)?.getAttribute('content') || '';
  const openGraph = {
    title: og('og:title'),
    description: og('og:description'),
    image: og('og:image'),
    url: og('og:url'),
    type: og('og:type'),
  };
  const brandNames = [og('og:site_name'), ...schemaNames(html), root.querySelector('img[class*="logo"], header img, a[rel="home"] img')?.getAttribute('alt') || ''].map((name) => name.trim()).filter((name) => name.length > 1 && name.length < 40);

  const viewport = !!root.querySelector('meta[name="viewport"]');
  const https = pageUrl.startsWith('https:');
  const mixedContent: { url: string; tag: string }[] = [];
  if (https) {
    const nodes: { el: HTMLElement; attr: string; tag: string }[] = [
      ...root.querySelectorAll('script[src]').map((el) => ({ el, attr: 'src', tag: 'script' })),
      ...root.querySelectorAll('img[src]').map((el) => ({ el, attr: 'src', tag: 'img' })),
      ...root.querySelectorAll('iframe[src]').map((el) => ({ el, attr: 'src', tag: 'iframe' })),
      ...root.querySelectorAll('link[rel="stylesheet"]').map((el) => ({ el, attr: 'href', tag: 'link' })),
      ...root.querySelectorAll('source[src]').map((el) => ({ el, attr: 'src', tag: 'source' })),
      ...root.querySelectorAll('video[src]').map((el) => ({ el, attr: 'src', tag: 'video' })),
      ...root.querySelectorAll('audio[src]').map((el) => ({ el, attr: 'src', tag: 'audio' })),
    ];
    for (const { el, attr, tag } of nodes) {
      const raw = el.getAttribute(attr) || '';
      if (raw.startsWith('http://')) mixedContent.push({ url: raw, tag });
    }
  }

  const internalLinks: string[] = [];
  const externalLinks: { url: string; text: string }[] = [];
  const seenI = new Set<string>();
  const seenE = new Set<string>();
  for (const a of root.querySelectorAll('a[href]')) {
    const abs = absUrl(a.getAttribute('href') || '', pageUrl);
    if (!abs) continue;
    if (hostKey(new URL(abs).hostname) === hostKey(new URL(pageUrl).hostname)) {
      if (!seenI.has(abs)) {
        seenI.add(abs);
        if (internalLinks.length < 200) internalLinks.push(abs);
      }
    } else if (!seenE.has(abs)) {
      seenE.add(abs);
      if (externalLinks.length < 80) externalLinks.push({ url: abs, text: textOf(a).slice(0, 120) });
    }
  }

  const citationDomains = [...new Set(externalLinks.map((l) => domainOf(l.url)).filter((d) => d && !SOCIAL.has(d)))];

  const generator = root.querySelector('meta[name="generator"]')?.getAttribute('content') || '';
  const htmlLower = html.toLowerCase();
  const wordpress = /wordpress/i.test(generator) || htmlLower.includes('/wp-content/') || htmlLower.includes('/wp-includes/');
  const articleAuthor = root.querySelector('meta[property="article:author"]')?.getAttribute('content') || '';
  const articleName = /^https?:/i.test(articleAuthor) ? '' : articleAuthor.trim();
  const byline = textOf(root.querySelector('.author, .byline, .entry-author, .post-author, [itemprop="author"], [rel="author"], a[href*="/author/"]'));
  const author =
    authorFromSchema(html) ||
    (root.querySelector('meta[name="author"]')?.getAttribute('content') || '').trim() ||
    articleName ||
    byline;

  const published =
    root.querySelector('meta[property="article:published_time"]')?.getAttribute('content') ||
    root.querySelector('time')?.getAttribute('datetime') ||
    undefined;
  const modified = root.querySelector('meta[property="article:modified_time"]')?.getAttribute('content') || undefined;

  const questionHeadings = headings
    .filter(
      (h) =>
        h.level >= 2 &&
        h.level <= 3 &&
        (/\?$/.test(h.text) || /^(how|what|why|when|where|which|can|does|is|are)\b/i.test(h.text)),
    )
    .map((h) => h.text);

  const paragraphs = contentRoot.querySelectorAll('p').map((p) => textOf(p)).filter((t) => t.length >= 40 && t.length <= 500);
  const answerPassages = paragraphs.slice(0, 6);

  const noindex = /noindex/.test(robotsMeta);
  const indexable = !noindex;

  return {
    url: pageUrl,
    indexable,
    title,
    titleLength: title.length,
    metaDescription,
    metaLength: metaDescription.length,
    robotsMeta,
    canonical,
    hreflang,
    headings,
    h1s: headings.filter((h) => h.level === 1).map((h) => h.text),
    wordCount: words.length,
    textSample: text.slice(0, 1800),
    simhash: simhashHex(text),
    images,
    jsonld,
    schemaTypes,
    openGraph,
    viewport,
    https,
    mixedContent,
    internalLinks,
    externalLinks,
    citationDomains,
    dates: { published, modified },
    author,
    brandNames,
    generator,
    seoPlugin: detectPlugin(html, generator),
    wordpress,
    answerPassages,
    questionHeadings,
  };
}

export function emptyParsed(url: string): ReturnType<typeof parseHtml> {
  return parseHtml('<html><head><title></title></head><body></body></html>', url);
}
