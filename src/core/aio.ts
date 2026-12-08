import type { AioPage, AioReport, CrawledPage } from '../shared/types';
import { aiBotAccess, type RobotsRules } from './robots';

const IMPORTANT = ['GPTBot', 'Google-Extended', 'PerplexityBot', 'ClaudeBot'];

function fresh(date?: string): boolean | null {
  if (!date) return null;
  const t = Date.parse(date);
  if (Number.isNaN(t)) return null;
  const months = (Date.now() - t) / (1000 * 60 * 60 * 24 * 30);
  return months <= 18;
}

export function pageAio(page: CrawledPage): { score: number; missing: string[] } {
  let score = 0;
  const missing: string[] = [];
  if (page.wordCount >= 300) score += 10;
  else if (page.wordCount >= 150) score += 5;
  else missing.push('substantive text');

  if (page.h1s.length === 1) score += 8;
  else missing.push('one clear H1');

  if (page.title && page.titleLength >= 15 && page.titleLength <= 60) score += 6;
  else missing.push('a focused title');

  if (page.questionHeadings.length) score += 10;
  else missing.push('question headings');

  if (page.answerPassages.length) score += 12;
  else missing.push('a direct answer paragraph');

  const types = page.schemaTypes.map((t) => t.toLowerCase());
  const schemaOk = page.jsonld.some((b) => b.ok) && types.some((t) => ['faqpage', 'howto', 'article', 'blogposting', 'newsarticle'].includes(t));
  if (schemaOk) score += 14;
  else missing.push('FAQ, HowTo, or Article schema');

  if (page.author) score += 8;
  else missing.push('an author');

  if (page.dates.published || page.dates.modified) score += 8;
  else missing.push('a visible date');

  if (page.citationDomains.length >= 2) score += 10;
  else if (page.citationDomains.length === 1) score += 5;
  else missing.push('citations to other sites');

  const isFresh = fresh(page.dates.modified || page.dates.published);
  if (isFresh === true) score += 8;
  else if (isFresh === false) {
    score += 3;
    missing.push('a recent update');
  }

  const h1 = (page.h1s[0] || '').toLowerCase();
  const title = page.title.toLowerCase();
  const shared = h1.split(/\W+/).filter((w) => w.length > 3 && title.includes(w));
  if (shared.length) score += 6;
  else missing.push('a title that matches the H1');

  return { score: Math.max(0, Math.min(100, score)), missing };
}

export function buildAio(pages: CrawledPage[], robots: RobotsRules | null, llms: { url: string; found: boolean; body: string }, startUrl: string): AioReport {
  const content = pages.filter((p) => p.status === 200 && p.indexable);
  const scored: AioPage[] = (content.length ? content : pages.filter((p) => p.status === 200)).map((p) => {
    const r = pageAio(p);
    return { url: p.url, score: r.score, missing: r.missing };
  });
  const avg = scored.length ? Math.round(scored.reduce((s, p) => s + p.score, 0) / scored.length) : 0;

  const quality: 'missing' | 'thin' | 'ok' = !llms.found
    ? 'missing'
    : llms.body.length > 80 && (/https?:\/\//.test(llms.body) || /\]\(/.test(llms.body))
      ? 'ok'
      : 'thin';

  const crawlers = aiBotAccess(robots, startUrl);
  const important = crawlers.filter((c) => IMPORTANT.includes(c.bot));
  const blockedImportant = important.filter((c) => c.status === 'blocked' || (c.status === 'inherits' && c.detail.includes('blocks')));

  const paths = pages.flatMap((p) => [p.url, ...p.internalLinks]);
  const about = paths.some((u) => /\/about\b|\/about-us\b|\/who-we-are\b|\/our-story\b/i.test(u)) || pages.some((p) => /^(about|about us|our story)\b/i.test(p.h1s[0] || '') || /^(about|about us|our story)\b/i.test(p.title));
  const contact = paths.some((u) => /\/contact\b/i.test(u)) || pages.some((p) => /^contact\b/i.test(p.h1s[0] || ''));
  const authorPage = paths.some((u) => /\/author\//i.test(u)) || pages.some((p) => p.author);

  let site = avg;
  if (quality === 'ok') site += 8;
  else if (quality === 'thin') site += 4;
  if (!blockedImportant.length) site += 8;
  else site -= 8;
  if (about) site += 4;
  if (contact) site += 4;
  if (authorPage) site += 4;
  site = Math.max(0, Math.min(100, site));

  const siteSignals = [
    { key: 'llms.txt', ok: quality === 'ok', note: quality === 'missing' ? `No file at ${llms.url}.` : quality === 'thin' ? 'llms.txt exists but has little for a model to follow.' : 'llms.txt lists the site in a form a model can read.' },
    { key: 'AI crawlers', ok: !blockedImportant.length, note: blockedImportant.length ? `Blocked or inherited block: ${blockedImportant.map((b) => b.bot).join(', ')}.` : 'GPTBot, Google-Extended, PerplexityBot, and ClaudeBot can fetch the homepage.' },
    { key: 'About', ok: about, note: about ? 'An about page was found.' : 'No about page in the crawl.' },
    { key: 'Contact', ok: contact, note: contact ? 'A contact page was found.' : 'No contact page in the crawl.' },
    { key: 'Author', ok: authorPage, note: authorPage ? `Author found${pages.find((p) => p.author) ? `: ${pages.find((p) => p.author)?.author}` : ' on an author page or byline'}. Sources: JSON-LD, meta author, article:author, rel=author, or a byline class.` : 'No author in JSON-LD, meta author, article:author, rel=author, or a byline class, and no author archive.' },
  ];

  return {
    siteScore: site,
    llmsTxt: {
      url: llms.url,
      found: llms.found,
      quality,
      excerpt: llms.body.slice(0, 280),
    },
    aiCrawlers: crawlers,
    pages: scored,
    siteSignals,
  };
}
