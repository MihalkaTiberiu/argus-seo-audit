import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { linksToHost } from '../src/core/backlinks';
import { buildIssues } from '../src/core/checks';
import { crawl } from '../src/core/crawl';
import { buildGaps } from '../src/core/gaps';
import { parseHtml } from '../src/core/html';
import { ruleIdeas } from '../src/core/ideas';
import { detectBrand, proposeTitle, titleIsTruncated, titlePixelWidth } from '../src/core/title';
import { filterValidatedTopics } from '../src/core/validate';
import { brandTerms } from '../src/core/queries';
import type { CrawledPage, KeywordReport, TopicGap } from '../src/shared/types';

function asPage(url: string, html: string, extra: Partial<CrawledPage> = {}): CrawledPage {
  return {
    ...parseHtml(html, url),
    status: 200,
    contentType: 'text/html',
    redirectChain: [{ url, status: 200 }],
    depth: 1,
    fromSitemap: false,
    inlinks: 2,
    imageByteFlags: [],
    xRobots: '',
    ...extra,
  };
}

const emptyKeywords = { seeds: [], suggestions: [], questions: [], serps: [], difficulty: [], trends: { available: false, keyword: '', points: [], related: [] }, competitors: [], platforms: [], targets: [], notes: [] } as KeywordReport;

describe('files are not pages', () => {
  it('skips a docx response and lists it as a linked file', async () => {
    const server = http.createServer((req, res) => {
      if ((req.url || '') === '/files/notes.docx') {
        res.writeHead(200, { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        res.end('PK fake docx');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html><head><title>Example guide</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main><h1>Example guide</h1><p>' + 'A full paragraph about the example guide for visitors. '.repeat(20) + '</p><a href="/files/notes.docx">Notes</a></main></body></html>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const result = await crawl({ startUrl: origin + '/', maxPages: 5, delayMs: 0, userAgent: 'ArgusBot/1.0', sleep: async () => undefined });
      expect(result.pages.some((page) => page.url.includes('.docx'))).toBe(false);
      expect(result.linkedFiles.some((file) => file.url.includes('.docx'))).toBe(true);
      const issues = buildIssues(result.pages, { robotsFound: false, sitemapFound: false, startUrl: origin + '/' });
      expect(issues.some((issue) => issue.urls.some((url) => url.includes('.docx')))).toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('templates and hubs', () => {
  it('does not call a zodiac-style series near-duplicates', () => {
    const shared = 'This weekly layout shows the same introduction, the same footer note, and the same call to read more. ';
    const signs = ['aries', 'taurus', 'gemini'];
    const pages = signs.map((sign) => asPage(
      `https://example.com/horoscope/daily/${sign}`,
      `<html><head><title>${sign} daily</title></head><body><main><h1>${sign} daily</h1><p>${shared}</p><p>Today ${sign} has a distinct note about the number ${sign.length} and the word ${sign}${sign}.</p></main></body></html>`,
    ));
    const issues = buildIssues(pages, { robotsFound: true, sitemapFound: true, startUrl: 'https://example.com/' });
    expect(issues.some((issue) => issue.code === 'duplicate_content')).toBe(false);
    expect(JSON.stringify(issues)).not.toMatch(/301/);
  });

  it('does not treat a hub and its child as cannibalisation', () => {
    const hub = asPage('https://example.com/meanings', '<html><head><title>Card meanings</title></head><body><main><h1>Card meanings</h1><p>' + 'The hub introduces the four groups in a complete paragraph. '.repeat(12) + '</p><a href="/meanings/cups">Cups</a></main></body></html>');
    const child = asPage('https://example.com/meanings/cups', '<html><head><title>Cups card meanings</title></head><body><main><h1>Cups card meanings</h1><p>' + 'Cups covers feelings in its own paragraph of useful detail. '.repeat(12) + '</p></main></body></html>');
    const gaps = buildGaps([hub, child], [], emptyKeywords);
    expect(gaps.cannibalization).toEqual([]);
    expect(JSON.stringify(gaps.merges)).not.toMatch(/301/);
  });
});

describe('titles and gaps', () => {
  it('leaves a 64 character title alone and keeps the hyphenated brand', () => {
    const fine = 'Workshop lamp guide for benches, home desks, and sheds';
    expect(fine.length).toBeLessThan(70);
    expect(titleIsTruncated(fine)).toBe(false);
    expect(titlePixelWidth(fine)).toBeLessThanOrEqual(600);
    const long = 'Workshop lamp guide for every bench in the building and the yard and the hall and the stair';
    expect(titleIsTruncated(long)).toBe(true);
    const html = `<html><head><meta property="og:site_name" content="Example-Site"><title>${long} | Example Site</title></head><body><h1>Workshop lamp guide</h1><p>Enough words to read.</p></body></html>`;
    const parsed = asPage('https://example.com/lamps', html);
    expect(detectBrand([parsed], 'Example')).toBe('Example-Site');
    const proposed = proposeTitle(parsed, 'Example-Site');
    expect(proposed).toContain('Example-Site');
    expect(proposed?.includes('Example Site')).toBe(false);
    const ideas = ruleIdeas({ name: 'Example', url: 'https://example.com', platform: 'other', pages: [parsed], gaps: { topics: [], questions: [], cannibalization: [], merges: [], notes: [] } });
    expect(ideas.titles.every((row) => row.proposed.includes('Example-Site'))).toBe(true);
  });

  it('keeps only full validated queries and verified links', () => {
    const topics: TopicGap[] = [
      { phrase: 'desk lamp repair', competitorCount: 4, yourCount: 0 },
      { phrase: 'card daily readings', competitorCount: 3, yourCount: 0 },
      { phrase: 'lotus example', competitorCount: 5, yourCount: 0 },
    ];
    const kept = filterValidatedTopics(
      topics,
      new Set(['desk lamp repair']),
      brandTerms(['lotus-example.com'], ['Lotus Example']),
      [{ keyword: 'lotus example', source: 'bing', related: [], paa: [], results: Array.from({ length: 6 }, (_, i) => ({ position: i + 1, url: `https://lotus-example.com/${i}`, domain: 'lotus-example.com', title: 'Lotus', pageType: 'article' as const })) }],
    );
    expect(kept.map((topic) => topic.phrase)).toEqual(['desk lamp repair']);
    const html = '<html><body><a href="https://example.com/guide" rel="nofollow ugc">the guide</a><p>example.com is mentioned here.</p></body></html>';
    const links = linksToHost(html, 'https://blog.example/post', 'example.com');
    expect(links).toEqual([{ href: 'https://example.com/guide', anchor: 'the guide', rel: 'nofollow ugc' }]);
  });
});
