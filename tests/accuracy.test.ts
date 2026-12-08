import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { buildActions } from '../src/core/actions';
import { buildAio } from '../src/core/aio';
import { buildIssues } from '../src/core/checks';
import { crawl } from '../src/core/crawl';
import { buildGaps } from '../src/core/gaps';
import { parseHtml } from '../src/core/html';
import { brandTerms, contiguousPhrases, isBrandPhrase, queriesFromHeadings } from '../src/core/queries';
import { grokBrief } from '../src/core/export';
import { howToFix } from '../src/core/fixes';
import type { AuditReport, CrawledPage, Ideas, Issue } from '../src/shared/types';
import { Store } from '../src/main/store';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const emptyIdeas = (): Ideas => ({ source: 'rules', titles: [], metas: [], faqs: [], briefs: [], internalLinks: [], llmsTxtDraft: '', notes: [] });

function page(url: string, html: string, extra: Partial<CrawledPage> = {}): CrawledPage {
  return {
    ...parseHtml(html, url),
    status: 200,
    contentType: 'text/html',
    redirectChain: [{ url, status: 200 }],
    depth: 0,
    fromSitemap: false,
    inlinks: 1,
    imageByteFlags: [],
    xRobots: '',
    securityBlock: false,
    ...extra,
  };
}

describe('redirects', () => {
  it('treats a trailing-slash 301 as a normal hop, not a failure or a loop', async () => {
    const server = http.createServer((req, res) => {
      const url = req.url || '/';
      if (url === '/guide') {
        res.writeHead(301, { location: '/guide/' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html><head><title>Guide</title></head><body><main><h1>Guide</h1><p>' + 'A useful paragraph about the guide topic. '.repeat(40) + '</p></main></body></html>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const result = await crawl({ startUrl: origin + '/guide', maxPages: 2, delayMs: 0, userAgent: 'ArgusBot/1.0', sleep: async () => undefined });
      expect(result.pages).toHaveLength(1);
      expect(result.pages[0].status).toBe(200);
      expect(result.pages[0].url.endsWith('/guide/')).toBe(true);
      const issues = buildIssues(result.pages, { robotsFound: false, sitemapFound: false, startUrl: origin + '/guide' });
      expect(issues.some((issue) => issue.code === 'http_error' || issue.code === 'redirect_loop' || issue.code === 'redirect_chain')).toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('reports a real cycle once, and not also as a failed page', async () => {
    const server = http.createServer((req, res) => {
      const url = req.url || '/';
      res.writeHead(301, { location: url === '/a' ? '/b' : '/a' });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const result = await crawl({ startUrl: origin + '/a', maxPages: 2, delayMs: 0, userAgent: 'ArgusBot/1.0', sleep: async () => undefined });
      const issues = buildIssues(result.pages, { robotsFound: false, sitemapFound: false, startUrl: origin + '/a' });
      const loop = issues.find((issue) => issue.code === 'redirect_loop');
      const failed = issues.find((issue) => issue.code === 'http_error');
      expect(loop?.urls.length).toBeGreaterThan(0);
      expect(failed?.urls.some((url) => loop?.urls.includes(url))).toBeFalsy();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('counts and content', () => {
  it('keeps Affects equal to the URL list in the action and the brief', () => {
    const urls = ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'];
    const issue: Issue = { id: 't1', code: 'title_length', category: 'index', severity: 'medium', title: 'Titles are too long', detail: 'Three titles.', urls };
    const actions = buildActions([issue], { platform: 'wordpress', seoPlugin: 'yoast', ideas: emptyIdeas(), siteUrl: 'https://example.com' });
    expect(actions[0].affectedCount).toBe(3);
    expect(actions[0].affectedUrls).toEqual(urls);
    expect(actions[0].howToFix).toContain('https://example.com/a');
    expect(actions[0].howToFix).toContain('https://example.com/c');
    const report = { actions, site: { host: 'example.com', url: 'https://example.com', platform: 'wordpress', seoPlugin: 'yoast', name: 'Example', wordpress: true }, scores: { technical: 1, aio: 1, overall: 1 } } as AuditReport;
    const brief = grokBrief(report);
    expect(brief).toContain('Affects 3.');
    for (const url of urls) expect(brief).toContain(url);
  });

  it('reads the author from JSON-LD and notices an about link', () => {
    const html = `<html><head><title>Notes</title>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"BlogPosting","headline":"Notes","author":{"@type":"Person","name":"Page Author"}}</script>
      </head><body><article><h1>Notes</h1><p>${'The workshop notes explain the lamp in plain language. '.repeat(20)}</p>
      <a href="/about">About</a></article></body></html>`;
    const parsed = parseHtml(html, 'https://example.com/notes');
    expect(parsed.author).toBe('Page Author');
    const aio = buildAio([page('https://example.com/notes', html)], null, { url: 'https://example.com/llms.txt', found: false, body: '' }, 'https://example.com/notes');
    expect(aio.siteSignals.find((signal) => signal.key === 'Author')?.ok).toBe(true);
    expect(aio.siteSignals.find((signal) => signal.key === 'About')?.ok).toBe(true);
  });

  it('measures a long page as main text and does not call it thin', () => {
    const html = `<html><body>
      <nav>${'Home Shop About '.repeat(30)}</nav>
      <main><p>Short hero.</p></main>
      <div class="entry">${'The workshop manual explains each lamp fitting in a full sentence. '.repeat(80)}</div>
      <footer>Footer links and copyright text.</footer>
      </body></html>`;
    const parsed = parseHtml(html, 'https://example.com/');
    expect(parsed.wordCount).toBeGreaterThan(300);
    const issues = buildIssues([page('https://example.com/', html)], { robotsFound: true, sitemapFound: true, startUrl: 'https://example.com/' });
    expect(issues.some((issue) => issue.code === 'thin_content' && issue.urls.includes('https://example.com/'))).toBe(false);
  });

  it('reports the measured word count on a thin page', () => {
    const html = '<html><body><main><h1>Short</h1><p>Only a handful of words live here today.</p></main></body></html>';
    const parsed = page('https://example.com/short', html);
    const issues = buildIssues([parsed], { robotsFound: true, sitemapFound: true, startUrl: 'https://example.com/short' });
    const thin = issues.find((issue) => issue.code === 'thin_content');
    expect(thin?.detail).toContain(`${parsed.wordCount} words`);
    expect(thin?.urls).toEqual(['https://example.com/short']);
  });

  it('does not treat one missing alt among many images as a severe finding', () => {
    const images = Array.from({ length: 30 }, (_, i) => `<img src="/${i}.jpg" alt="lamp ${i}">`).join('') + '<img src="/bare.jpg">';
    const html = `<html><body><main><h1>Lamps</h1>${images}<p>${'A captioned gallery of workshop lamps for the guide. '.repeat(20)}</p></main></body></html>`;
    const issues = buildIssues([page('https://example.com/', html)], { robotsFound: true, sitemapFound: true, startUrl: 'https://example.com/' });
    const alt = issues.find((issue) => issue.code === 'missing_alt');
    expect(alt?.severity).toBe('low');
    expect(alt?.detail).toContain('1 of 31');
    const advice = howToFix(alt!, { platform: 'wordpress', seoPlugin: 'yoast', ideas: emptyIdeas(), siteUrl: 'https://example.com/' });
    expect(advice.toLowerCase()).not.toContain('marketplace uploader');
  });
});

describe('keyword gaps', () => {
  it('drops titles, brand names, and fragments, and keeps a real query', () => {
    const title = 'Free Lamp Guide Online: Desk & Daily Checks';
    expect(queriesFromHeadings([title]).join(' | ')).not.toContain(title);
    expect(queriesFromHeadings([title]).some((query) => query.includes('lamp guide'))).toBe(true);
    const brands = brandTerms(['lotus-lamps.example'], ['Lotus Lamps | Home']);
    expect(isBrandPhrase('lotus lamps', brands)).toBe(true);
    expect(isBrandPhrase('lamp repair guide', brands)).toBe(false);
    const text = 'The meanings of pleasure sit beside lamp repair guide and lamp repair guide again, plus the pleasure of lamps.';
    const phrases = contiguousPhrases(text);
    expect(phrases.has('meanings pleasure')).toBe(false);
    expect(phrases.has('pleasure lamps')).toBe(false);
    expect(phrases.get('lamp repair guide')).toBeGreaterThan(0);
    const yours = page('https://example.com/', `<html><head><title>${title}</title></head><body><main><h1>Daily notes</h1><p>lamp repair guide appears once.</p></main></body></html>`);
    const theirs = page('https://lotus-lamps.example/', `<html><head><title>Lotus Lamps | Home</title></head><body><main><h1>Lotus Lamps</h1><p>${text}</p></main></body></html>`);
    const gaps = buildGaps([yours], [theirs], { seeds: [], suggestions: [], questions: [], serps: [], difficulty: [], trends: { available: false, keyword: '', points: [], related: [] }, competitors: [{ domain: 'lotus-lamps.example', appearances: 2, sampleUrls: [] }], platforms: [], targets: [], notes: [] });
    const topics = gaps.topics.map((topic) => topic.phrase);
    expect(topics).not.toContain('lotus lamps');
    expect(topics).not.toContain('meanings pleasure');
    expect(topics).not.toContain(title.toLowerCase());
  });
});

describe('security responses', () => {
  it('reports 403 separately and slows the crawl', async () => {
    const pauses: number[] = [];
    const server = http.createServer((_req, res) => {
      res.writeHead(403, { 'content-type': 'text/html' });
      res.end('<html><title>Just a moment...</title><body>cf-challenge</body></html>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const result = await crawl({
        startUrl: origin + '/',
        maxPages: 1,
        delayMs: 200,
        userAgent: 'ArgusBot/1.0',
        sleep: async (ms) => { pauses.push(ms); },
      });
      const issues = buildIssues(result.pages, { robotsFound: false, sitemapFound: false, startUrl: origin + '/' });
      expect(issues.some((issue) => issue.code === 'blocked_by_security')).toBe(true);
      expect(issues.some((issue) => issue.code === 'http_error')).toBe(false);
      expect(result.pages[0].securityBlock).toBe(true);
      expect(pauses.some((ms) => ms >= 400)).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('saved projects', () => {
  it('keeps an older project and ignores a removed platform value', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-migrate-'));
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'data', 'projects.json'), JSON.stringify([{
      id: 'prj_old',
      name: 'Example',
      url: 'https://example.com',
      platform: 'retired',
      competitors: ['https://other.example'],
      targetKeywords: ['desk lamp'],
      country: 'US',
      gscProperty: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }]));
    const projects = new Store(path.join(dir, 'data')).projects();
    expect(projects).toHaveLength(1);
    expect(projects[0].platform).toBe('other');
    expect(projects[0].url).toBe('https://example.com');
  });
});
