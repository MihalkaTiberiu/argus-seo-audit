import type { CrawledPage, Issue, IssueCategory, Severity } from '../shared/types';
import { SECURITY_LABEL } from './security';
import { coveredBySeries, seriesGroups, stripBoilerplate, textSimilarity } from './structure';
import { titleIsTruncated, titlePixelWidth } from './title';
import { hostKey, isCanonicalHop, normalizeUrl } from './url';

let seq = 0;
function issue(
  code: string,
  category: IssueCategory,
  severity: Severity,
  title: string,
  detail: string,
  urls: string[],
): Issue {
  seq += 1;
  return { id: `${code}-${seq}`, code, category, severity, title, detail, urls };
}

function normTitle(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function buildIssues(pages: CrawledPage[], ctx: { robotsFound: boolean; sitemapFound: boolean; startUrl: string }): Issue[] {
  seq = 0;
  const issues: Issue[] = [];
  const startHost = hostKey(new URL(ctx.startUrl).hostname);
  const htmlPages = pages.filter((p) => p.status === 200 && !p.securityBlock);
  const security = pages.filter((p) => p.securityBlock);
  if (security.length) {
    issues.push(issue('blocked_by_security', 'crawl', 'medium', SECURITY_LABEL, `${security.length} URLs returned 403, 429, or a firewall challenge. Argus slowed down and tried once more. These are not broken pages.`, unique(security.map((p) => p.url))));
  }
  const loops = pages.filter((p) => isRedirectLoop(p));
  if (loops.length) {
    issues.push(issue('redirect_loop', 'crawl', 'high', 'A redirect loop was detected', 'The chain repeats a URL, or it takes more than five hops and never settles. A single trailing-slash or https redirect is not a loop.', unique(loops.map((p) => p.url))));
  }
  const loopUrls = new Set(loops.map((p) => p.url));
  const securityUrls = new Set(security.map((p) => p.url));

  const failed = pages.filter((p) => !p.securityBlock && !loopUrls.has(p.url) && (p.status >= 500 || p.status === 0));
  const missing = pages.filter((p) => !p.securityBlock && !loopUrls.has(p.url) && p.status >= 400 && p.status < 500 && p.status !== 403 && p.status !== 429);
  if (failed.length) {
    issues.push(issue('http_error', 'crawl', 'high', 'Pages failed to load', `${failed.length} URLs returned a server error or could not be fetched. Counted separately from firewall blocks and redirect loops.`, unique(failed.map((p) => p.url))));
  }
  if (missing.length) {
    issues.push(issue('http_not_found', 'crawl', 'high', 'Broken URLs in the crawl', `${missing.length} URLs returned a client error (often 404).`, unique(missing.map((p) => p.url))));
  }

  const longRedirects = pages.filter((p) => !loopUrls.has(p.url) && !securityUrls.has(p.url) && extraRedirects(p) >= 2);
  if (longRedirects.length) {
    issues.push(issue('redirect_chain', 'crawl', 'medium', 'Redirect chains are longer than one hop', 'Each extra hop slows the crawl. A single 301 or 308 that only adds a trailing slash, switches to https, or adds www is normal and is not listed here.', unique(longRedirects.map((p) => p.url))));
  }

  const byFinal = new Map(htmlPages.map((p) => [normalizeUrl(p.url) || p.url, p]));
  const brokenLinks: string[] = [];
  for (const page of htmlPages) {
    for (const link of page.internalLinks) {
      const target = byFinal.get(link);
      if (target && (target.status >= 400 || target.status === 0)) brokenLinks.push(page.url);
    }
  }
  const brokenSources = [...new Set(brokenLinks)];
  if (brokenSources.length) {
    issues.push(issue('broken_internal_link', 'links', 'high', 'Pages link to URLs that fail', 'Update or remove internal links that land on an error.', brokenSources));
  }

  const indexable = htmlPages.filter((p) => p.indexable);
  const missingTitle = indexable.filter((p) => !p.title);
  if (missingTitle.length) issues.push(issue('missing_title', 'index', 'high', 'Indexable pages are missing a title', 'The title is the strongest on-page hint for both classic search and answer engines.', missingTitle.map((p) => p.url)));
  const badTitle = indexable.filter((p) => p.title && (p.titleLength < 15 || titleIsTruncated(p.title)));
  if (badTitle.length) issues.push(issue('title_length', 'index', 'low', 'Titles are likely truncated in search results', badTitle.map((p) => `${p.url}: ${p.titleLength} characters, about ${titlePixelWidth(p.title)} px at 20px Arial. Flagged above 600 px or 70 characters.`).join('\n'), badTitle.map((p) => p.url)));

  const titleGroups = new Map<string, string[]>();
  for (const p of indexable) {
    if (!p.title) continue;
    const key = normTitle(p.title);
    titleGroups.set(key, [...(titleGroups.get(key) ?? []), p.url]);
  }
  for (const [title, urls] of titleGroups) {
    if (urls.length < 2) continue;
    issues.push(issue('duplicate_title', 'content', 'medium', 'Several pages share one title', `"${title.slice(0, 80)}" is used on ${urls.length} indexable URLs. Search engines may struggle to choose one.`, urls));
  }

  const missingMeta = indexable.filter((p) => !p.metaDescription);
  if (missingMeta.length) issues.push(issue('missing_meta', 'index', 'medium', 'Meta descriptions are missing', 'Write a 120–155 character description that answers the query in the first sentence.', missingMeta.map((p) => p.url)));
  const badMeta = indexable.filter((p) => p.metaDescription && (p.metaLength < 50 || p.metaLength > 160));
  if (badMeta.length) issues.push(issue('meta_length', 'index', 'low', 'Meta descriptions are the wrong length', 'Under 50 characters wastes the snippet. Over 160 is truncated.', badMeta.map((p) => p.url)));
  const metaGroups = new Map<string, string[]>();
  for (const p of indexable) {
    if (!p.metaDescription) continue;
    const key = normTitle(p.metaDescription);
    metaGroups.set(key, [...(metaGroups.get(key) ?? []), p.url]);
  }
  for (const [meta, urls] of metaGroups) {
    if (urls.length < 2) continue;
    issues.push(issue('duplicate_meta', 'content', 'low', 'Meta descriptions are duplicated', `"${meta.slice(0, 90)}" is reused. Write a description that is specific to each URL.`, urls));
  }

  const missingH1 = indexable.filter((p) => p.h1s.length === 0);
  if (missingH1.length) issues.push(issue('missing_h1', 'content', 'medium', 'Pages have no H1', 'Use one H1 that states the topic of the page in plain language.', missingH1.map((p) => p.url)));
  const multiH1 = indexable.filter((p) => p.h1s.length > 1);
  if (multiH1.length) issues.push(issue('multiple_h1', 'content', 'low', 'Pages have more than one H1', 'Keep a single H1. Demote the others to H2.', multiH1.map((p) => p.url)));

  const skips = indexable.filter((p) => {
    const levels = p.headings.map((h) => h.level);
    for (let i = 1; i < levels.length; i++) if (levels[i] > levels[i - 1] + 1) return true;
    return false;
  });
  if (skips.length) issues.push(issue('heading_skip', 'content', 'low', 'Heading levels skip a step', 'Go H1 then H2 then H3. Skipped levels make the outline harder to parse.', skips.map((p) => p.url)));

  const thin = indexable.filter((p) => p.wordCount < 300 && p.wordCount > 0);
  if (thin.length) {
    const measured = thin.map((p) => `${p.url}: ${p.wordCount} words of main text`).join('\n');
    issues.push(issue('thin_content', 'content', 'medium', 'Thin pages', `${thin.length} indexable pages have under 300 words of main text after nav, footer, and sidebar are removed.\n${measured}`, unique(thin.map((p) => p.url))));
  }
  const empty = indexable.filter((p) => p.wordCount === 0);
  if (empty.length) issues.push(issue('empty_content', 'content', 'high', 'Pages with no main text', 'Measured 0 words of main text after nav, footer, and sidebar were removed.', unique(empty.map((p) => p.url))));

  const dupClusters = distinctiveDuplicates(indexable.filter((p) => p.wordCount >= 80));
  for (const urls of dupClusters) {
    issues.push(issue('duplicate_content', 'content', 'medium', 'Review near-duplicate main text', 'Review before applying. After shared template sentences were removed, the remaining main text is near-identical. This is not a redirect or delete instruction, and templated series are excluded.', urls));
  }

  const missingCanon = indexable.filter((p) => !p.canonical);
  if (missingCanon.length) issues.push(issue('missing_canonical', 'index', 'low', 'Canonical link is missing', 'Add a rel=canonical that points at the preferred URL of the page.', missingCanon.map((p) => p.url)));
  const badCanon = indexable.filter((p) => {
    if (!p.canonical) return false;
    const c = normalizeUrl(p.canonical);
    const self = normalizeUrl(p.url);
    return !!c && !!self && c !== self;
  });
  if (badCanon.length) issues.push(issue('canonical_mismatch', 'index', 'medium', 'Canonical points somewhere else', 'Confirm the canonical is intentional. If the page should rank, the canonical should be itself.', badCanon.map((p) => p.url)));

  const badHreflang = indexable.filter((p) => p.hreflang.some((h) => h.lang && !/^(x-default|[a-z]{2}(-[a-zA-Z0-9]{2,8})?)$/.test(h.lang)));
  if (badHreflang.length) issues.push(issue('hreflang_invalid', 'index', 'medium', 'hreflang values look invalid', 'Use language tags like en or en-US, or x-default.', badHreflang.map((p) => p.url)));
  const missingSelf = indexable.filter((p) => {
    if (!p.hreflang.length) return false;
    const self = normalizeUrl(p.url);
    return !p.hreflang.some((h) => normalizeUrl(h.href) === self);
  });
  if (missingSelf.length) issues.push(issue('hreflang_missing_self', 'index', 'medium', 'hreflang set does not include this URL', 'Each page in an hreflang cluster should list itself.', missingSelf.map((p) => p.url)));

  const home = htmlPages.find((p) => normalizeUrl(p.url) === normalizeUrl(ctx.startUrl)) || htmlPages[0];
  if (home && !home.indexable) issues.push(issue('noindex_home', 'index', 'high', 'The homepage is noindex', 'A noindex homepage keeps the site out of search and out of most AI answers.', [home.url]));
  const noindex = htmlPages.filter((p) => !p.indexable && p.url !== home?.url);
  if (noindex.length) issues.push(issue('noindex', 'index', 'info', 'Some pages are noindex', 'Confirm these are meant to stay out of search. Templates, tags, and thin archives often should be noindex. Important guides should not.', noindex.map((p) => p.url)));

  const deep = indexable.filter((p) => (p.depth ?? 0) >= 4);
  if (deep.length) issues.push(issue('deep_page', 'links', 'medium', 'Important pages sit four or more clicks from home', 'Add links from a hub or the homepage so people and crawlers reach them sooner.', deep.map((p) => p.url)));

  const startNorm = normalizeUrl(ctx.startUrl);
  const orphans = htmlPages.filter((p) => p.indexable && normalizeUrl(p.url) !== startNorm && p.inlinks === 0);
  if (orphans.length) issues.push(issue('orphan_page', 'links', 'high', 'Orphan pages have no internal links', 'These URLs were found (often via the sitemap) but nothing in the crawl links to them.', orphans.map((p) => p.url)));

  const altRows = htmlPages.map((p) => ({
    url: p.url,
    missing: p.images.filter((img) => !img.alt || !img.alt.trim()).length,
    total: p.images.length,
  })).filter((row) => row.missing > 0);
  const altSevere = altRows.filter((row) => row.missing >= 3 && row.missing / Math.max(1, row.total) > 0.2);
  const altMild = altRows.filter((row) => !altSevere.includes(row));
  if (altMild.length) {
    issues.push(issue('missing_alt', 'media', 'low', 'A few images have no alt text', altMild.map((row) => `${row.url}: ${row.missing} of ${row.total} images have no alt text.`).join('\n'), unique(altMild.map((row) => row.url))));
  }
  if (altSevere.length) {
    issues.push(issue('missing_alt_many', 'media', 'medium', 'Many images have no alt text', altSevere.map((row) => `${row.url}: ${row.missing} of ${row.total} images have no alt text.`).join('\n'), unique(altSevere.map((row) => row.url))));
  }
  const missingDim = htmlPages.filter((p) => p.images.some((img) => !img.width || !img.height));
  if (missingDim.length) issues.push(issue('image_dimensions', 'media', 'low', 'Images lack width and height', 'Set width and height (or aspect-ratio) so the layout does not jump while images load.', missingDim.map((p) => p.url)));
  const large = htmlPages.filter((p) => p.imageByteFlags.length);
  if (large.length) issues.push(issue('image_large', 'media', 'medium', 'Some images are over 300 KB', 'Compress them and serve a modern format. Large images hurt LCP.', large.map((p) => p.url)));

  const badLd = htmlPages.filter((p) => p.jsonld.some((b) => !b.ok));
  if (badLd.length) {
    const detail = badLd
      .slice(0, 5)
      .map((p) => `${p.url}: ${p.jsonld.flatMap((b) => b.errors).slice(0, 2).join(' ')}`)
      .join(' ');
    issues.push(issue('jsonld_invalid', 'schema', 'medium', 'Structured data has errors', detail || 'One or more JSON-LD blocks failed validation.', badLd.map((p) => p.url)));
  }

  const missingOg = indexable.filter((p) => !p.openGraph.title || !p.openGraph.description || !p.openGraph.image);
  if (missingOg.length) issues.push(issue('missing_og', 'social', 'low', 'Open Graph tags are incomplete', 'Add og:title, og:description, and og:image so shares and some AI previews have a clean summary.', missingOg.map((p) => p.url)));
  const missingViewport = htmlPages.filter((p) => p.status === 200 && !p.viewport);
  if (missingViewport.length) issues.push(issue('missing_viewport', 'index', 'medium', 'The mobile viewport tag is missing', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', missingViewport.map((p) => p.url)));

  const insecure = htmlPages.filter((p) => !p.https);
  if (insecure.length) issues.push(issue('not_https', 'crawl', 'high', 'Pages are still on HTTP', 'Serve every page over HTTPS and redirect HTTP to HTTPS in one hop.', insecure.map((p) => p.url)));
  const mixed = htmlPages.filter((p) => p.mixedContent.length);
  if (mixed.length) issues.push(issue('mixed_content', 'crawl', 'high', 'HTTPS pages load HTTP resources', 'Change script, image, and stylesheet URLs to https so browsers do not block them.', mixed.map((p) => p.url)));

  if (!ctx.robotsFound) issues.push(issue('missing_robots', 'crawl', 'low', 'robots.txt was not found', 'Publish a robots.txt that allows search and the AI crawlers you want, and point at the sitemap.', [ctx.startUrl]));
  if (!ctx.sitemapFound) issues.push(issue('missing_sitemap', 'crawl', 'medium', 'No sitemap.xml was found', 'Publish a sitemap and mention it in robots.txt. On WordPress this is usually automatic once indexing is enabled.', [ctx.startUrl]));

  if (!startHost) return issues;
  return issues;
}

function unique(urls: string[]): string[] {
  return [...new Set(urls)];
}

function redirectHops(page: CrawledPage): { url: string; status: number }[] {
  return page.redirectChain.filter((hop) => hop.status >= 300 && hop.status < 400);
}

export function isRedirectLoop(page: CrawledPage): boolean {
  const urls = page.redirectChain.map((hop) => hop.url);
  const seen = new Set<string>();
  for (const url of urls) {
    if (seen.has(url)) return true;
    seen.add(url);
  }
  return redirectHops(page).length > 5;
}

function extraRedirects(page: CrawledPage): number {
  const hops = redirectHops(page);
  if (page.status === 200 && hops.length === 1 && (hops[0].status === 301 || hops[0].status === 308) && isCanonicalHop(hops[0].url, page.url)) return 0;
  return hops.length;
}

function distinctiveDuplicates(pages: CrawledPage[]): string[][] {
  const series = seriesGroups(pages.map((page) => page.url));
  const stripped = stripBoilerplate(pages.map((page) => ({ url: page.url, text: page.textSample })));
  const parent = pages.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  const union = (a: number, b: number) => {
    const left = find(a);
    const right = find(b);
    if (left !== right) parent[left] = right;
  };
  for (let i = 0; i < pages.length; i++) {
    for (let j = i + 1; j < pages.length; j++) {
      const pair = [pages[i].url, pages[j].url];
      if (coveredBySeries(pair, series)) continue;
      const left = stripped.get(pages[i].url) || '';
      const right = stripped.get(pages[j].url) || '';
      if (textSimilarity(left, right) >= 0.85) union(i, j);
    }
  }
  const groups = new Map<number, string[]>();
  pages.forEach((page, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), page.url]);
  });
  return [...groups.values()].filter((group) => group.length > 1 && !coveredBySeries(group, series));
}
