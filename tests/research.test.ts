import { describe, expect, it } from 'vitest';
import { estimateDifficulty } from '../src/core/difficulty';
import { parseSuggest } from '../src/core/keywords';
import { ngrams } from '../src/core/ngrams';
import { parseBing } from '../src/core/serp';
import { parsePsi } from '../src/core/psi';
import { strikingDistance } from '../src/core/gsc';
import { grokBrief, reportToMarkdown } from '../src/core/export';
import type { AuditReport, SerpSnapshot } from '../src/shared/types';

describe('free research parsers', () => {
  it('parses autocomplete JSON', () => {
    expect(parseSuggest('["lamp",["desk lamp","lamp repair"]]')).toEqual(['desk lamp', 'lamp repair']);
  });

  it('decodes Bing result URLs and ignores the wrapper', () => {
    const target = Buffer.from('https://example.com/guides/lamps').toString('base64');
    const html = `<li class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=a1${target}">Lamp guide</a></h2></li>`;
    const parsed = parseBing(html, 'lamp guide');
    expect(parsed.results[0].url).toContain('example.com/guides/lamps');
    expect(parsed.results[0].domain).toBe('example.com');
  });

  it('labels difficulty as an estimate and does not invent volume', () => {
    const snapshot: SerpSnapshot = {
      keyword: 'desk lamp repair',
      source: 'bing',
      related: [],
      paa: ['How do you replace a bulb?'],
      results: [
        { position: 1, url: 'https://en.wikipedia.org/wiki/Lamp', domain: 'wikipedia.org', title: 'Lamp', pageType: 'article' },
        { position: 2, url: 'https://www.reddit.com/r/lighting', domain: 'reddit.com', title: 'r/lighting', pageType: 'forum' },
        { position: 3, url: 'https://repairs.example/lamp-repair', domain: 'repairs.example', title: 'Repair', pageType: 'article' },
      ],
    };
    const estimate = estimateDifficulty(snapshot, 'example.com');
    expect(estimate.estimate).toBe(true);
    expect(estimate.score).not.toBeNull();
    expect(estimate).not.toHaveProperty('volume');
    expect(estimate.reasons.join(' ')).toMatch(/estimate/i);
    expect(estimate.youAppear).toBe(false);
  });

  it('extracts phrases without stopwords', () => {
    const counts = ngrams('The field guide manual and the field guide notes');
    expect(counts.get('field guide')).toBeGreaterThan(0);
    expect(counts.has('the fool')).toBe(false);
  });

  it('reads PageSpeed lab metrics', () => {
    const psi = parsePsi(JSON.stringify({
      lighthouseResult: {
        categories: { performance: { score: 0.42 } },
        audits: {
          'largest-contentful-paint': { numericValue: 4200 },
          'cumulative-layout-shift': { numericValue: 0.21 },
          'interaction-to-next-paint': { numericValue: 180 },
        },
      },
    }), 'https://example.com', true);
    expect(psi.score).toBe(42);
    expect(psi.lcpMs).toBe(4200);
    expect(psi.cls).toBe(0.21);
    expect(psi.keyless).toBe(true);
  });

  it('keeps striking-distance queries between positions 8 and 20', () => {
    const rows = strikingDistance([
      { query: 'near', page: 'https://example.com/a', clicks: 2, impressions: 40, ctr: 0.05, position: 11 },
      { query: 'top', page: 'https://example.com/b', clicks: 9, impressions: 100, ctr: 0.09, position: 3 },
      { query: 'far', page: 'https://example.com/c', clicks: 0, impressions: 10, ctr: 0, position: 28 },
    ]);
    expect(rows.map((r) => r.query)).toEqual(['near']);
  });
});

describe('exporters', () => {
  it('writes a grok brief of at most 20 imperative actions', () => {
    const actions = Array.from({ length: 25 }, (_, i) => ({
      id: `a${i}`,
      code: 'title_length',
      category: 'index' as const,
      title: `Rewrite title ${i} on the fool page`,
      impact: 'medium' as const,
      effort: 'low' as const,
      bucket: 'quick' as const,
      affectedUrls: [`https://example.com/card/${i}`],
      affectedCount: 1,
      howToFix: `Open https://example.com/card/${i} and set a 50 character title in Yoast SEO.`,
      evidence: 'Title is 80 characters.',
    }));
    const report = {
      version: 1,
      site: { name: 'Example', url: 'https://example.com', host: 'example.com', platform: 'wordpress', seoPlugin: 'yoast', wordpress: true },
      scores: { technical: 60, aio: 40, overall: 51 },
      actions,
      notes: [],
      pages: [],
      issues: [],
      keywords: { seeds: [], suggestions: [], questions: [], serps: [], difficulty: [], trends: { available: false, keyword: '', points: [], related: [] }, competitors: [], notes: [] },
      gaps: { topics: [], questions: [], cannibalization: [], merges: [], notes: [] },
      backlinks: { partial: true, commonCrawl: { index: null, capturedUrls: 0, sample: [] }, mentions: { query: '', source: 'bing', pages: [] }, referringDomains: [], outbound: [], notes: [] },
      performance: [],
      gsc: null,
      ideas: { source: 'rules', titles: [], metas: [], faqs: [], briefs: [], internalLinks: [], llmsTxtDraft: '', notes: [] },
      compare: null,
      aio: { siteScore: 40, llmsTxt: { url: '', found: false, quality: 'missing', excerpt: '' }, aiCrawlers: [], pages: [], siteSignals: [] },
      crawl: { pagesCrawled: 1, maxPages: 10, delayMs: 0, robotsFound: true, sitemapFound: false, sitemapCount: 0, llmsFound: false, blockedCount: 0 },
      id: 'r',
      projectId: 'p',
      crawledAt: '2026-12-07T00:00:00.000Z',
      finishedAt: '2026-12-07T00:00:00.000Z',
    linkedFiles: [],
    } as unknown as AuditReport;
    const brief = grokBrief(report);
    expect(brief).toMatch(/Do not invent search volumes/);
    expect(brief.match(/^## \d+\./gm)?.length).toBe(20);
    expect(brief).toContain('https://example.com/card/0');
    expect(brief).not.toContain('https://example.com/card/24');
    const full = reportToMarkdown(report);
    expect(full).toContain('Quick wins');
    expect(full).toContain('Yoast');
  });
});
