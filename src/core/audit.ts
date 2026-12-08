import type {
  AuditReport,
  CrawledPage,
  GapReport,
  GscReport,
  Issue,
  KeywordReport,
  Platform,
  Progress,
  Suggestion,
} from '../shared/types';
import { buildActions } from './actions';
import { buildAio } from './aio';
import { commonCrawlCoverage, findMentions, outboundDomains, toBacklinkReport, verifyMentions } from './backlinks';
import { buildIssues } from './checks';
import { compareReports } from './compare';
import { crawl } from './crawl';
import { competitorHints, estimateDifficulty, SERP_PLATFORMS } from './difficulty';
import { buildGaps } from './gaps';
import { aiPrompt, mergeAiIdeas, ruleIdeas } from './ideas';
import { classifySuggestion, fetchSuggestions, parseWikiOpenSearch, suggestQueries } from './keywords';
import { fetchPsi } from './psi';
import { codesForUrl, siteTechnical, technicalScoreFor } from './score';
import { fetchSerp } from './serp';
import { fetchTrends, seasonNote } from './trends';
import { brandTerms, queriesFromHeadings } from './queries';
import { filterValidatedTopics, validatedQuerySet } from './validate';
import { lowCtr } from './gsc';
import { hostKey, normalizeUrl } from './url';

export interface AuditRequest {
  id: string;
  projectId: string;
  name: string;
  url: string;
  platform: Platform;
  competitors: string[];
  targetKeywords: string[];
  country: string;
  maxPages: number;
  delayMs: number;
  competitorPages: number;
  userAgent: string;
  enrich: boolean;
  psiKey?: string | null;
  previous?: AuditReport | null;
}

export interface AuditDeps {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (progress: Progress) => void;
  signal?: AbortSignal;
  gsc?: (() => Promise<GscReport | null>) | null;
  ai?: ((system: string, user: string) => Promise<{ source: 'ollama' | 'xai'; text: string } | null>) | null;
}

const HONESTY = [
  'Keyword difficulty and topic gaps are estimates from public result pages and from the words on the crawled pages. Argus does not have search volumes and will not invent them.',
  'Backlink data is partial: Common Crawl coverage of your own URLs, plus pages that show up for a quoted search of your domain. It is not a full link index.',
  'Autocomplete suggestions are queries people start to type. They are not search volumes.',
];

export async function runAudit(req: AuditRequest, deps: AuditDeps = {}): Promise<AuditReport> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const progress = (phase: string, message: string, current?: number, total?: number, etaMs?: number) =>
    deps.onProgress?.({ phase, message, current, total, etaMs });
  const started = new Date().toISOString();
  progress('crawl', `Crawling ${req.url}`, 0, req.maxPages, req.maxPages * req.delayMs);

  const crawled = await crawl({
    startUrl: req.url,
    maxPages: req.maxPages,
    delayMs: req.delayMs,
    userAgent: req.userAgent,
    fetchImpl,
    sleep,
    signal: deps.signal,
    onPage: (_page, index) => progress('crawl', `Crawled ${index} of up to ${req.maxPages}`, index, req.maxPages, Math.max(0, req.maxPages - index) * req.delayMs),
  });

  if (deps.signal?.aborted) throw new Error('Audit cancelled');
  progress('checks', 'Reading titles, links, schema, and AI-search signals');
  const issues = buildIssues(crawled.pages, {
    robotsFound: !!crawled.robots,
    sitemapFound: crawled.sitemapFound,
    startUrl: req.url,
  });
  const aio = buildAio(crawled.pages, crawled.robots, crawled.llms, req.url);
  if (aio.llmsTxt.quality === 'missing') {
    issues.push(makeIssue('missing_llms', 'aio', 'medium', 'llms.txt is missing', `Answer engines look for ${aio.llmsTxt.url}. A short Markdown file helps them find the pages worth citing.`, [req.url]));
  }
  const blockedBots = aio.aiCrawlers.filter((b) => ['GPTBot', 'Google-Extended', 'PerplexityBot', 'ClaudeBot'].includes(b.bot) && (b.status === 'blocked' || b.detail.includes('blocks')));
  if (blockedBots.length) {
    issues.push(makeIssue('ai_bots_blocked', 'aio', 'high', 'AI crawlers are blocked', blockedBots.map((b) => `${b.bot}: ${b.detail}`).join(' '), [req.url]));
  }
  if (aio.siteSignals.find((s) => s.key === 'About' && !s.ok)) {
    issues.push(makeIssue('missing_about', 'aio', 'medium', 'No about page in the crawl', 'About and contact pages are the simplest E-E-A-T signals you can add.', [req.url]));
  }
  if (aio.siteSignals.find((s) => s.key === 'Author' && !s.ok)) {
    issues.push(makeIssue('missing_author', 'aio', 'medium', 'No author byline', 'Name a person or the studio on guides, and link the byline to an author page.', [req.url]));
  }
  const faqCandidates = crawled.pages.filter((p) => p.questionHeadings.length >= 2 && !p.schemaTypes.some((t) => t.toLowerCase() === 'faqpage'));
  if (faqCandidates.length) {
    issues.push(makeIssue('missing_faq_schema', 'aio', 'medium', 'Question headings have no FAQ schema', 'Add FAQPage schema only for questions the page actually answers.', faqCandidates.map((p) => p.url)));
  }

  const seedList = collectSeeds(req, crawled.pages);
  let keywords = blankKeywords(seedList, 'Keyword research was skipped.');
  let competitorPages: CrawledPage[] = [];
  if (req.enrich) {
    keywords = await researchKeywords(req, seedList, fetchImpl, sleep, deps.signal, progress);
    const hosts = (req.competitors.length ? req.competitors : keywords.competitors.slice(0, 3).map((c) => c.domain)).slice(0, 5);
    progress('competitors', hosts.length ? `Crawling ${hosts.length} competitor site${hosts.length > 1 ? 's' : ''}` : 'No competitor domains to crawl');
    for (const host of hosts) {
      if (deps.signal?.aborted) throw new Error('Audit cancelled');
      const start = normalizeUrl(/^https?:\/\//i.test(host) ? host : `https://${host}`);
      if (!start || hostKey(new URL(start).hostname) === hostKey(new URL(req.url).hostname)) continue;
      try {
        const result = await crawl({
          startUrl: start,
          maxPages: req.competitorPages,
          delayMs: Math.max(req.delayMs, 800),
          userAgent: req.userAgent,
          fetchImpl,
          sleep,
          signal: deps.signal,
        });
        competitorPages.push(...result.pages);
      } catch (err) {
        keywords.notes.push(`Competitor ${host} was not crawled: ${err instanceof Error ? err.message : 'failed'}.`);
      }
    }
  }

  const gaps = buildGaps(crawled.pages, competitorPages, keywords);
  const allowedQueries = validatedQuerySet([
    ...keywords.suggestions.map((row) => row.text),
    ...keywords.serps.flatMap((row) => [row.keyword, ...row.related, ...row.paa]),
    ...keywords.trends.related,
  ]);
  gaps.topics = req.enrich ? filterValidatedTopics(gaps.topics, allowedQueries, brandTerms(keywords.competitors.map((row) => row.domain), competitorPages.map((page) => page.title)), keywords.serps) : [];
  gaps.notes.push(req.enrich ? 'A topic is listed only when the full phrase is an autocomplete suggestion, a related search, or a Trends query. Stitched n-grams are dropped.' : 'Topic gaps need autocomplete or related-search phrases, so this crawler-only run has none.');
  keywords.targets = [...new Set([...keywords.seeds, ...keywords.suggestions.map((row) => row.text)])].slice(0, 30).map((keyword) => mapKeyword(keyword, crawled.pages));
  keywords.platforms = [...new Set(keywords.serps.flatMap((row) => row.results.map((result) => result.domain).filter((domain) => SERP_PLATFORMS.has(domain))))];
  if (keywords.platforms.length) keywords.notes.push(`SERP features and platforms, not competitors: ${keywords.platforms.join(', ')}.`);
  addGapIssues(issues, gaps, keywords, req.url);

  let backlinks = toBacklinkReport(
    { index: null, capturedUrls: 0, sample: [], error: req.enrich ? undefined : 'Not requested.' },
    { query: '', source: 'bing', pages: [] },
    outboundDomains(crawled.pages),
  );
  if (req.enrich) {
    progress('backlinks', 'Checking Common Crawl and public mentions');
    const host = hostKey(new URL(req.url).hostname);
    const cc = await commonCrawlCoverage(host, fetchImpl, deps.signal);
    const found = await findMentions(host, fetchImpl, deps.signal);
    const checked = await verifyMentions(found.pages, host, fetchImpl, sleep, deps.signal, keywords.competitors.map((row) => row.domain));
    backlinks = toBacklinkReport(cc, { ...found, pages: checked.backlinks }, outboundDomains(crawled.pages), checked.mentions);
  }

  const performance = [];
  if (req.enrich) {
    progress('performance', 'Running PageSpeed Insights (mobile)');
    const psiSignal = anySignal(deps.signal, 50000);
    performance.push(await fetchPsi(req.url, req.psiKey, fetchImpl, psiSignal));
    const poor = performance.filter((p) => (p.lcpMs != null && p.lcpMs > 4000) || (p.cls != null && p.cls > 0.25) || (p.score != null && p.score < 50));
    if (poor.length) {
      issues.push(makeIssue('cwv_poor', 'performance', 'high', 'Mobile performance is poor', poor.map((p) => `${p.url}: score ${p.score ?? '—'}, LCP ${p.lcpMs ?? '—'} ms, CLS ${p.cls ?? '—'}.`).join(' '), poor.map((p) => p.url)));
    }
  }

  let gsc: GscReport | null = null;
  if (deps.gsc) {
    progress('gsc', 'Reading Search Console');
    try {
      gsc = await deps.gsc();
      if (gsc && gsc.striking.length) {
        issues.push(makeIssue('striking_distance', 'keywords', 'high', 'Queries sit in striking distance', `Source: Search Console, ${gsc.startDate} to ${gsc.endDate}. Positions 8–20.\n` + gsc.striking.slice(0, 8).map((r) => `${r.query} (position ${r.position.toFixed(1)}, ${r.impressions} impressions) → ${r.page}`).join('\n'), [...new Set(gsc.striking.map((r) => r.page))].slice(0, 15)));
      }
      const weakCtr = gsc ? lowCtr(gsc.rows) : [];
      if (gsc && weakCtr.length) {
        issues.push(makeIssue('low_ctr', 'keywords', 'medium', 'High impressions with a low click rate', `Source: Search Console, ${gsc.startDate} to ${gsc.endDate}. Impressions are at least 50 and CTR is under 3%. Review the title before changing it.\n` + weakCtr.slice(0, 8).map((row) => `${row.query}: ${row.impressions} impressions, ${(row.ctr * 100).toFixed(1)}% CTR, ${row.page}`).join('\n'), [...new Set(weakCtr.map((row) => row.page))].slice(0, 15)));
      }
      } catch (err) {
      gsc = { property: '', startDate: '', endDate: '', rows: [], striking: [], error: err instanceof Error ? err.message : 'Search Console failed.' };
    }
  }

  progress('actions', 'Writing the action plan');
  const wordpress = crawled.pages.some((p) => p.wordpress) || req.platform === 'wordpress';
  const platform: Platform = wordpress || req.platform === 'wordpress' ? 'wordpress' : 'other';
  const seoPlugin = crawled.pages.find((p) => p.seoPlugin)?.seoPlugin ?? null;
  let ideas = ruleIdeas({ name: req.name, url: req.url, platform, pages: crawled.pages, gaps });
  if (deps.ai) {
    progress('ai', 'Asking the model to redraft titles and answers');
    try {
      const prompt = aiPrompt(ideas, crawled.pages);
      const reply = await deps.ai(prompt.system, prompt.user);
      if (reply?.text) ideas = mergeAiIdeas(ideas, reply.source, reply.text);
    } catch (err) {
      ideas.notes.push(`The model was not used: ${err instanceof Error ? err.message : 'failed'}. Rule-based drafts are still here.`);
    }
  }

  const actions = buildActions(issues, { platform, seoPlugin, ideas, siteUrl: req.url });
  const pages = crawled.pages.map((page) => {
    const codes = codesForUrl(page.url, issues);
    const aioPage = aio.pages.find((p) => p.url === page.url);
    return {
      url: page.url,
      status: page.status,
      depth: page.depth,
      title: page.title,
      metaDescription: page.metaDescription,
      h1: page.h1s[0] || '',
      wordCount: page.wordCount,
      indexable: page.indexable,
      canonical: page.canonical,
      technicalScore: technicalScoreFor(page.url, codes),
      aioScore: aioPage?.score ?? 0,
      codes,
      inlinks: page.inlinks,
      schemaTypes: page.schemaTypes,
      questionHeadings: page.questionHeadings,
    };
  });
  const technical = siteTechnical(pages, issues);
  const scores = {
    technical,
    aio: aio.siteScore,
    overall: Math.round(technical * 0.55 + aio.siteScore * 0.45),
  };
  const notes = [...HONESTY];
  if (crawled.blocked.length) notes.push(`${crawled.blocked.length} URLs were skipped because robots.txt disallows them.`);
  if (!req.enrich) notes.push('This run used the crawler only. Run a full audit to add autocomplete, result pages, mentions, and PageSpeed.');
  notes.push(gsc && !gsc.error ? 'Search Console figures are measured clicks and impressions. Difficulty and Trends numbers are estimates.' : 'Search Console is not connected, so difficulty and Trends numbers are estimates, not measured demand.');
  for (const note of keywords.notes) if (!notes.includes(note)) notes.push(note);
  for (const err of crawled.errors) notes.push(err);

  const report: AuditReport = {
    version: 1,
    id: req.id,
    projectId: req.projectId,
    crawledAt: started,
    finishedAt: new Date().toISOString(),
    site: { name: req.name, url: req.url, host: hostKey(new URL(normalizeUrl(req.url) || req.url).hostname), platform, seoPlugin, wordpress },
    scores,
    pages,
    issues,
    actions,
    aio,
    keywords,
    gaps,
    backlinks,
    performance,
    gsc,
    ideas,
    compare: null,
    notes,
    linkedFiles: crawled.linkedFiles,
    crawl: {
      pagesCrawled: crawled.pages.length,
      maxPages: req.maxPages,
      delayMs: req.delayMs,
      robotsFound: !!crawled.robots,
      sitemapFound: crawled.sitemapFound,
      sitemapCount: crawled.sitemapUrls.length,
      llmsFound: crawled.llms.found,
      blockedCount: crawled.blocked.length,
    },
  };
  if (req.previous) report.compare = compareReports(req.previous, report);
  progress('done', 'Audit complete', report.pages.length, report.pages.length);
  return report;
}

function makeIssue(code: string, category: Issue['category'], severity: Issue['severity'], title: string, detail: string, urls: string[]): Issue {
  return { id: `${code}-${urls[0] || 'site'}`, code, category, severity, title, detail, urls };
}

function collectSeeds(req: AuditRequest, pages: CrawledPage[]): string[] {
  const titles = new Set(pages.map((p) => p.title.trim().toLowerCase()).filter(Boolean));
  const out: string[] = [];
  const push = (value: string) => {
    const text = value.replace(/\s+/g, ' ').trim();
    if (text.length < 3 || text.length > 60) return;
    if (titles.has(text.toLowerCase())) return;
    if (out.some((s) => s.toLowerCase() === text.toLowerCase())) return;
    out.push(text);
  };
  req.targetKeywords.forEach(push);
  const home = pages.find((p) => p.status === 200 && !p.securityBlock) || pages.find((p) => p.status === 200);
  const headings = home ? [home.title, ...home.h1s, ...pages.flatMap((p) => p.h1s).slice(0, 8)] : [];
  for (const query of queriesFromHeadings(headings)) push(query);
  return out.slice(0, 4);
}

function blankKeywords(seeds: string[], note: string): KeywordReport {
  return {
    seeds,
    suggestions: [],
    questions: [],
    serps: [],
    difficulty: [],
    trends: { available: false, keyword: seeds[0] || '', points: [], related: [], reason: note },
    competitors: [],
    platforms: [],
    targets: [],
    notes: [note],
  };
}

function mapKeyword(keyword: string, pages: CrawledPage[]): { keyword: string; url: string | null; label: string } {
  const words = keyword.toLowerCase().split(/\s+/).filter((word) => word.length > 2);
  let best: CrawledPage | null = null;
  let score = 0;
  for (const page of pages) {
    if (page.status !== 200 || page.securityBlock) continue;
    const hay = `${page.title} ${page.h1s.join(' ')}`.toLowerCase();
    const hit = words.filter((word) => hay.includes(word)).length;
    if (hit > score) {
      score = hit;
      best = page;
    }
  }
  if (!best || score < Math.min(words.length, 2)) return { keyword, url: null, label: 'new page needed' };
  return { keyword, url: best.url, label: `existing page, ${score} of ${words.length} query words in the title or H1` };
}

async function researchKeywords(
  req: AuditRequest,
  seeds: string[],
  fetchImpl: typeof fetch,
  sleep: (ms: number) => Promise<void>,
  signal: AbortSignal | undefined,
  progress: (phase: string, message: string, current?: number, total?: number) => void,
): Promise<KeywordReport> {
  const report = blankKeywords(seeds, 'Suggestions are from Google and Bing autocomplete. They are not search volumes.');
  const suggestions: Suggestion[] = [];
  const seen = new Set<string>();
  const queries: { q: string; kind: Suggestion['kind']; source: 'google' | 'bing' }[] = [];
  seeds.forEach((seed, index) => {
    for (const item of suggestQueries(seed, index === 0)) queries.push({ ...item, source: 'google' });
    queries.push({ q: seed, kind: 'seed', source: 'bing' });
    for (const item of suggestQueries(seed, false).filter((i) => i.kind === 'question')) queries.push({ ...item, source: 'bing' });
  });
  const limited = queries.slice(0, 70);
  progress('keywords', `Asking Google and Bing for suggestions`, 0, limited.length);
  for (let i = 0; i < limited.length; i++) {
    if (signal?.aborted) throw new Error('Audit cancelled');
    const item = limited[i];
    try {
      await sleep(i === 0 ? 0 : 280);
      const rows = await fetchSuggestions(item.q, item.source, fetchImpl, signal);
      for (const text of rows) {
        const key = text.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        suggestions.push({ text, source: item.source, from: item.q, kind: classifySuggestion(text, item.kind) });
      }
    } catch (err) {
      report.notes.push(`${item.source} suggest failed for “${item.q}”: ${err instanceof Error ? err.message : 'failed'}.`);
    }
    if (i % 8 === 0) progress('keywords', `Suggestions ${i + 1} of ${limited.length}`, i + 1, limited.length);
  }
  report.suggestions = suggestions.slice(0, 80);
  report.questions = report.suggestions.filter((s) => s.kind === 'question').map((s) => s.text).slice(0, 30);

  const serpKeywords = [...seeds, ...report.questions, ...report.suggestions.map((s) => s.text)]
    .filter((value, index, all) => all.findIndex((v) => v.toLowerCase() === value.toLowerCase()) === index)
    .slice(0, 8);
  progress('serp', `Reading public results for ${serpKeywords.length} queries`, 0, serpKeywords.length);
  const yourHost = hostKey(new URL(req.url).hostname);
  for (let i = 0; i < serpKeywords.length; i++) {
    if (signal?.aborted) throw new Error('Audit cancelled');
    await sleep(i === 0 ? 0 : 1500);
    const snapshot = await fetchSerp(serpKeywords[i], fetchImpl, signal);
    report.serps.push(snapshot);
    report.difficulty.push(estimateDifficulty(snapshot, yourHost));
    progress('serp', `Results for “${serpKeywords[i]}” via ${snapshot.source}`, i + 1, serpKeywords.length);
  }
  report.competitors = competitorHints(report.serps, yourHost);
  if (seeds[0]) {
    progress('trends', `Asking Google Trends about “${seeds[0]}”`);
    report.trends = await fetchTrends(seeds[0], req.country === 'US' ? 'US' : req.country, fetchImpl, anySignal(signal, 12000));
    if (!report.trends.available && report.trends.reason) report.notes.push(`Trends: ${report.trends.reason}`);
    const season = seasonNote(report.trends.points);
    if (season) report.notes.push(season);
    try {
      const wiki = await fetchImpl(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(seeds[0])}&limit=6&namespace=0&format=json`, { signal });
      if (wiki.ok) report.trends.related.push(...parseWikiOpenSearch(await wiki.text()));
    } catch {
      report.notes.push('Wikipedia related topics were not available.');
    }
  }
  const failed = report.serps.filter((s) => s.results.length < 3);
  if (failed.length === report.serps.length && report.serps.length) {
    report.notes.push('No result page returned a list Argus could read. Autocomplete suggestions are still listed. Difficulty is unknown.');
  }
  return report;
}

function addGapIssues(issues: Issue[], gaps: GapReport, keywords: KeywordReport, siteUrl: string) {
  if (gaps.topics.length) {
    issues.push(makeIssue('content_gap', 'keywords', 'medium', 'Competitors cover topics this crawl does not', gaps.topics.slice(0, 8).map((t) => `${t.phrase} (seen ${t.competitorCount} times on competitor pages)`).join('\n'), [siteUrl]));
  }
  if (gaps.cannibalization.length) {
    const urls = [...new Set(gaps.cannibalization.flatMap((c) => c.urls))];
    issues.push(makeIssue('cannibalization', 'keywords', 'high', 'More than one URL targets the same idea', gaps.cannibalization.slice(0, 6).map((c) => `${c.keyword}: ${c.urls.join(', ')}`).join('\n'), urls));
  }
  const openings = keywords.difficulty.filter((d) => !d.youAppear && (d.band === 'easier' || d.band === 'mixed') && d.score != null);
  if (openings.length) {
    issues.push(makeIssue('keyword_opportunity', 'keywords', 'medium', 'Queries where you do not appear in the sampled results', openings.map((d) => `${d.keyword} — estimated difficulty ${d.score} (${d.band}). ${d.reasons[0]}`).join('\n'), [siteUrl]));
  }
}

function anySignal(parent: AbortSignal | undefined, ms: number): AbortSignal {
  const timed = AbortSignal.timeout(ms);
  if (!parent) return timed;
  return AbortSignal.any([parent, timed]);
}
