import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAudit } from '../src/core/audit';
import { grokBrief } from '../src/core/export';
import type { AddressInfo } from 'node:net';

const HOME = `<!doctype html><html><head>
<meta name="generator" content="WordPress 6.5 / Yoast SEO">
<title>Field notes | The complete guide to every desk lamp in the workshop manual and more</title>
<link rel="canonical" href="__ORIGIN__/">
</head><body>
<h1>Field guide</h1>
<p>${'The lamp begins the workshop notes and stands for a new start. '.repeat(20)}</p>
<a href="/meanings">Meanings</a>
<a href="/thin">Thin</a>
<a href="/private">Private</a>
<a href="/missing">Missing</a>
<a href="/dup-a">Dup A</a>
<a href="/dup-b">Dup B</a>
<img src="/hero.jpg">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"Meanings"}</script>
</body></html>`;

const MEANINGS = `<!doctype html><html><head>
<title>Workshop notes</title>
<meta name="description" content="Short.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="__ORIGIN__/meanings">
</head><body>
<main>
<h1>Workshop notes</h1>
<h2>How do you change a bulb?</h2>
<p>A bulb change starts with the power off. It is not a warning to rush. Read it as an invitation to start before you feel ready, then look at the next step for the cost of that start.</p>
<p>Written by <a href="/author/guide">Guide Author</a> on <time datetime="2026-01-15">January 15, 2026</time>.</p>
<a href="https://en.wikipedia.org/wiki/Lamp">Wikipedia</a>
<a href="https://www.britannica.com/topic/lamp">Britannica</a>
</main>
</body></html>`;

const THIN = `<!doctype html><html><head><title>Workshop notes</title><meta name="robots" content="index"></head><body><h1>Notes</h1><h3>Skipped</h3><p>Too short to rank.</p></body></html>`;

const DUP_A = `<!doctype html><html><head><title>Lamp notes</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><article><h1>Lamps</h1><p>${'The lamp notes cover fittings, switches, and light in a workshop. '.repeat(12)}</p></article></body></html>`;
const DUP_B = DUP_A;

function page(html: string, origin: string) {
  return html.replaceAll('__ORIGIN__', origin);
}

describe('local crawl audit', () => {
  let server: http.Server;
  let origin = '';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = req.url || '/';
      if (url === '/robots.txt') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('User-agent: *\nDisallow: /private\nSitemap: ' + origin + '/sitemap.xml\n');
        return;
      }
      if (url === '/sitemap.xml') {
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(`<urlset><url><loc>${origin}/meanings</loc></url><url><loc>${origin}/orphan</loc></url></urlset>`);
        return;
      }
      if (url === '/llms.txt') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('# Notes\n- [Guide](' + origin + '/meanings)');
        return;
      }
      const routes: Record<string, { status: number; html: string }> = {
        '/': { status: 200, html: page(HOME, origin) },
        '/meanings': { status: 200, html: page(MEANINGS, origin) },
        '/thin': { status: 200, html: THIN },
        '/dup-a': { status: 200, html: DUP_A },
        '/dup-b': { status: 200, html: DUP_B },
        '/orphan': { status: 200, html: '<html><head><title>Orphan spread</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>Orphan</h1><p>' + 'A three card spread for a daily question. '.repeat(20) + '</p></body></html>' },
        '/missing': { status: 404, html: 'missing' },
        '/private': { status: 200, html: '<html><title>Secret</title></html>' },
      };
      const hit = routes[url.split('?')[0]];
      if (!hit) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('no');
        return;
      }
      res.writeHead(hit.status, { 'content-type': 'text/html' });
      res.end(hit.html);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('respects robots, finds broken links, and writes WordPress fixes', async () => {
    const report = await runAudit(
      {
        id: 'aud_test',
        projectId: 'prj_test',
        name: 'Fixture',
        url: origin + '/',
        platform: 'other',
        competitors: [],
        targetKeywords: [],
        country: 'US',
        maxPages: 20,
        delayMs: 0,
        competitorPages: 1,
        userAgent: 'ArgusBot/1.0',
        enrich: false,
      },
      { sleep: async () => undefined },
    );
    const urls = report.pages.map((p) => new URL(p.url).pathname);
    expect(urls).toContain('/');
    expect(urls).toContain('/meanings');
    expect(urls).not.toContain('/private');
    expect(report.crawl.robotsFound).toBe(true);
    expect(report.crawl.sitemapFound).toBe(true);
    expect(report.issues.some((i) => i.code === 'broken_internal_link' || i.code === 'http_not_found')).toBe(true);
    expect(report.issues.some((i) => i.code === 'missing_alt')).toBe(true);
    expect(report.issues.some((i) => i.code === 'duplicate_title' || i.code === 'duplicate_content')).toBe(true);
    expect(report.issues.some((i) => i.code === 'orphan_page')).toBe(true);
    expect(report.site.wordpress).toBe(true);
    expect(report.site.seoPlugin).toBe('yoast');
    const titleFix = report.actions.find((a) => a.code === 'title_length' || a.code === 'missing_title');
    expect(titleFix?.howToFix.toLowerCase()).toContain('yoast');
    expect(report.scores.overall).toBeGreaterThanOrEqual(0);
    expect(report.scores.overall).toBeLessThanOrEqual(100);
    const brief = grokBrief(report);
    expect(brief).toMatch(/Do not invent search volumes/);
    expect(brief.match(/^## \d+\./gm)!.length).toBeLessThanOrEqual(20);
    expect(JSON.stringify(report.keywords)).not.toMatch(/search volume":\s*\d+/);
  });
});
