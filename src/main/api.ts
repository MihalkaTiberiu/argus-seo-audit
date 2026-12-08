import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { grokBrief, issuesCsv, pagesCsv, reportToMarkdown } from '../core/export';
import { fetchProfile } from '../core/discover';
import { fetchSerp } from '../core/serp';
import { competitorHints } from '../core/difficulty';
import { collectSeedsForSuggest, normalizeProjectUrl } from './project-input';
import type { Project } from '../shared/types';
import { draftWithModel, ollamaAlive } from './ai';
import { connectGsc, gscSites } from './gsc-auth';
import type { AppPaths } from './paths';
import type { Runner } from './runner';
import { isSecretName, type SecretBox } from './secrets';
import type { Store } from './store';

export interface ServerContext {
  store: Store;
  secrets: SecretBox;
  runner: Runner;
  paths: AppPaths;
  rendererDir: string;
  openExternal: (url: string) => void;
}

export function createServer(ctx: ServerContext): http.Server {
  return http.createServer((req, res) => {
    void handle(req, res, ctx).catch((err) => send(res, 500, { error: err instanceof Error ? err.message : 'Server error' }));
  });
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse, ctx: ServerContext) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/')) {
    serveStatic(ctx.rendererDir, pathname, res);
    return;
  }
  if (isWrite(req.method || 'GET') && !writeAllowed(req)) {
    send(res, 403, { error: 'Cross-site writes are refused.' });
    return;
  }
  if (pathname === '/api/v1/session' && req.method === 'GET') {
    if (!sessionAllowed(req)) {
      send(res, 403, { error: 'Session is only available to the Argus window.' });
      return;
    }
    const settings = ctx.store.settings();
    send(res, 200, { token: settings.apiToken, port: settings.apiPort, encryption: ctx.secrets.available, encryptionNote: ctx.secrets.reason });
    return;
  }
  const settings = ctx.store.settings();
  if (!authorized(req, settings.apiToken)) {
    send(res, 401, { error: 'Missing or wrong API token.' });
    return;
  }

  if (pathname === '/api/v1/health') return send(res, 200, { ok: true });
  if (pathname === '/api/v1/settings' && req.method === 'GET') {
    const { apiToken, ...rest } = settings;
    return send(res, 200, { ...rest, apiToken, encryption: ctx.secrets.available, encryptionNote: ctx.secrets.reason });
  }
  if (pathname === '/api/v1/settings' && req.method === 'PUT') {
    const body = (await readBody(req)) as Partial<typeof settings>;
    ctx.store.saveSettings({ ...settings, ...body, apiToken: body.apiToken || settings.apiToken });
    return send(res, 200, ctx.store.settings());
  }
  if (pathname === '/api/v1/settings/token' && req.method === 'POST') {
    ctx.store.saveSettings({ ...settings, apiToken: crypto.randomBytes(24).toString('hex') });
    return send(res, 200, { apiToken: ctx.store.settings().apiToken });
  }
  if (pathname === '/api/v1/secrets' && req.method === 'GET') {
    return send(res, 200, {
      xai: ctx.secrets.has('xai'),
      psi: ctx.secrets.has('psi'),
      gscClientId: ctx.secrets.has('gscClientId'),
      gscClientSecret: ctx.secrets.has('gscClientSecret'),
      gscRefresh: ctx.secrets.has('gscRefresh'),
      encryption: ctx.secrets.available,
    });
  }
  if (pathname === '/api/v1/secrets' && req.method === 'PUT') {
    const body = (await readBody(req)) as { name?: string; value?: string };
    if (!body.name || !isSecretName(body.name)) return send(res, 400, { error: 'Unknown secret.' });
    ctx.secrets.set(body.name, body.value || '');
    return send(res, 200, { ok: true, name: body.name, saved: !!body.value });
  }
  if (pathname === '/api/v1/projects' && req.method === 'GET') return send(res, 200, { projects: ctx.store.projects() });
  if (pathname === '/api/v1/projects' && req.method === 'POST') {
    const body = (await readBody(req)) as Partial<Project>;
    const project = normalizeIncoming(body);
    return send(res, 201, ctx.store.saveProject(project));
  }
  const projectMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)(.*)$/);
  if (projectMatch) {
    const id = decodeURIComponent(projectMatch[1]);
    const rest = projectMatch[2] || '';
    const project = ctx.store.projects().find((p) => p.id === id);
    if (!project) return send(res, 404, { error: 'Project not found.' });
    if (rest === '' && req.method === 'PUT') {
      const body = (await readBody(req)) as Partial<Project>;
      return send(res, 200, ctx.store.saveProject({ ...project, ...normalizeIncoming({ ...project, ...body }), id: project.id, createdAt: project.createdAt }));
    }
    if (rest === '' && req.method === 'DELETE') {
      ctx.store.deleteProject(id);
      return send(res, 200, { ok: true });
    }
    if (rest === '/suggest-competitors' && req.method === 'POST') {
      const seeds = collectSeedsForSuggest(project).slice(0, 3);
      const serps = [];
      for (const seed of seeds) serps.push(await fetchSerp(seed, fetch));
      const hints = competitorHints(serps, safeHost(project.url));
      return send(res, 200, { seeds, competitors: hints.slice(0, 5), note: hints.length ? 'Suggested from public result pages. Estimates, not a paid competitor database.' : 'No result list could be read. Add competitors by hand.' });
    }
    if (rest === '/audits' && req.method === 'GET') return send(res, 200, { audits: ctx.store.listAudits(id) });
  }

  if (pathname === '/api/v1/audit' && req.method === 'POST') {
    const body = (await readBody(req)) as { projectId?: string; url?: string; name?: string; platform?: Project['platform']; maxPages?: number };
    let project = body.projectId ? ctx.store.projects().find((p) => p.id === body.projectId) : undefined;
    if (!project && body.url) {
      project = ctx.store.saveProject(normalizeIncoming({ name: body.name || body.url, url: body.url, platform: body.platform || 'other' }));
    }
    if (!project) return send(res, 400, { error: 'Provide projectId or url.' });
    const state = ctx.runner.start(project, { maxPages: body.maxPages });
    res.writeHead(202, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ auditId: state.id, projectId: project.id, status: state.status }));
    return;
  }
  const auditMatch = pathname.match(/^\/api\/v1\/audits\/([^/]+)(\/cancel)?$/);
  if (auditMatch && req.method === 'GET') {
    const state = ctx.runner.find(decodeURIComponent(auditMatch[1]));
    if (!state) return send(res, 404, { error: 'Audit not found.' });
    return send(res, 200, state);
  }
  if (auditMatch && auditMatch[2] && req.method === 'POST') {
    ctx.runner.cancel(decodeURIComponent(auditMatch[1]));
    return send(res, 200, { ok: true });
  }

  if (pathname.startsWith('/api/v1/reports/latest')) {
    const projectId = url.searchParams.get('projectId') || undefined;
    const latest = ctx.store.latestReport(projectId);
    if (!latest) {
      if (url.searchParams.get('soft') === '1' && pathname === '/api/v1/reports/latest') return send(res, 200, null);
      return send(res, 404, { error: 'No finished audit yet.' });
    }
    const report = latest.report;
    if (pathname.endsWith('.grok.md')) return text(res, grokBrief(report), 'text/markdown; charset=utf-8');
    if (pathname.endsWith('.md')) return text(res, reportToMarkdown(report), 'text/markdown; charset=utf-8');
    if (pathname.endsWith('.issues.csv')) return text(res, issuesCsv(report), 'text/csv; charset=utf-8');
    if (pathname.endsWith('.pages.csv')) return text(res, pagesCsv(report), 'text/csv; charset=utf-8');
    return send(res, 200, report);
  }

  if (pathname === '/api/v1/grok/review' && req.method === 'POST') {
    const body = (await readBody(req)) as { projectId?: string };
    const latest = ctx.store.latestReport(body.projectId);
    if (!latest) return send(res, 404, { error: 'No finished audit yet.' });
    const brief = grokBrief(latest.report);
    const system = 'You are reviewing an SEO and AI-search brief for a site owner. Return a tight plan: what to do first, what to skip, and any risk in the proposed fixes. Do not invent search volumes, traffic, or backlink counts. The difficulty numbers are estimates.';
    try {
      const reply = await draftWithModel(system, brief, ctx.store.settings(), ctx.secrets);
      if (!reply) return send(res, 400, { error: 'Add an xAI key or start Ollama (qwen3:8b) to get an in-app review. Copy and the outbox still work without a model.' });
      return send(res, 200, reply);
    } catch (err) {
      return send(res, 502, { error: err instanceof Error ? err.message : 'The model request failed.' });
    }
  }
  if (pathname === '/api/v1/grok/outbox' && req.method === 'POST') {
    const body = (await readBody(req)) as { projectId?: string };
    const latest = ctx.store.latestReport(body.projectId);
    if (!latest) return send(res, 404, { error: 'No finished audit yet.' });
    const settings = ctx.store.settings();
    const dir = settings.outboxDir || ctx.paths.outboxDefault;
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
    const host = latest.report.site.host || 'site';
    const briefPath = path.join(dir, `argus-brief-${host}-${stamp}.md`);
    const reportPath = path.join(dir, `argus-report-${host}-${stamp}.md`);
    fs.writeFileSync(briefPath, grokBrief(latest.report));
    fs.writeFileSync(reportPath, reportToMarkdown(latest.report));
    return send(res, 200, { directory: dir, briefPath, reportPath });
  }
  if (pathname === '/api/v1/ollama/test' && req.method === 'POST') {
    const alive = await ollamaAlive(ctx.store.settings().ollamaUrl);
    return send(res, 200, { ok: alive, url: ctx.store.settings().ollamaUrl, model: ctx.store.settings().ollamaModel });
  }
  if (pathname === '/api/v1/gsc/connect' && req.method === 'POST') {
    try {
      const result = await connectGsc(ctx.secrets, ctx.openExternal);
      return send(res, 200, result);
    } catch (err) {
      return send(res, 400, { error: err instanceof Error ? err.message : 'Search Console connection failed.' });
    }
  }
  if (pathname === '/api/v1/discover' && req.method === 'POST') {
    const body = (await readBody(req)) as { url?: string };
    const target = normalizeProjectUrl(body.url || '');
    if (!target) return send(res, 400, { error: 'Enter a valid http(s) URL.' });
    try {
      const profile = await fetchProfile(target);
      const serps = [];
      for (const seed of profile.keywords.slice(0, 2)) serps.push(await fetchSerp(seed, fetch));
      const competitors = competitorHints(serps, safeHost(profile.url)).slice(0, 5);
      return send(res, 200, { ...profile, competitors, competitorNote: competitors.length ? 'Competitors are domains that showed up for the seed queries. Edit the list before you run the audit.' : 'No competitor domains could be read from public results. Add them yourself if you want them crawled.' });
    } catch (err) {
      return send(res, 502, { error: err instanceof Error ? err.message : 'Could not read that site.' });
    }
  }
  if (pathname === '/api/v1/gsc/sites' && req.method === 'GET') {
    try {
      return send(res, 200, { sites: await gscSites(ctx.secrets) });
    } catch (err) {
      return send(res, 400, { error: err instanceof Error ? err.message : 'Search Console is not connected.' });
    }
  }
  send(res, 404, { error: 'Not found.' });
}

function normalizeIncoming(body: Partial<Project>): Project {
  const url = normalizeProjectUrl(body.url || '');
  if (!url) throw new Error('Enter a valid http(s) URL.');
  const now = new Date().toISOString();
  return {
    id: body.id || 'prj_' + crypto.randomBytes(6).toString('hex'),
    name: (body.name || safeHost(url) || 'Site').trim(),
    url,
    platform: body.platform === 'wordpress' ? 'wordpress' : 'other',
    competitors: (body.competitors || []).map((c) => c.trim()).filter(Boolean).slice(0, 5),
    targetKeywords: (body.targetKeywords || []).map((k) => k.trim()).filter(Boolean).slice(0, 20),
    country: (body.country || 'US').trim() || 'US',
    gscProperty: body.gscProperty || '',
    createdAt: body.createdAt || now,
    updatedAt: now,
  };
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function authorized(req: http.IncomingMessage, token: string): boolean {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const given = Buffer.from(match[1]);
  const expected = Buffer.from(token);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(given, expected);
}

function isWrite(method: string): boolean {
  return method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
}

function siteHeader(req: http.IncomingMessage): string | null {
  const value = req.headers['sec-fetch-site'];
  if (value == null) return null;
  return Array.isArray(value) ? value[0] : value;
}

function writeAllowed(req: http.IncomingMessage): boolean {
  const site = siteHeader(req);
  if (site == null || site === '') return true;
  return site === 'same-origin' || site === 'none';
}

function sessionAllowed(req: http.IncomingMessage): boolean {
  return writeAllowed(req);
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function text(res: http.ServerResponse, body: string, type: string) {
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function readBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Body must be JSON.'));
      }
    });
    req.on('error', reject);
  });
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

function serveStatic(root: string, pathname: string, res: http.ServerResponse) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(root, requested));
  if (!file.startsWith(path.normalize(root))) {
    res.writeHead(403);
    res.end();
    return;
  }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(root, 'index.html');
  if (!fs.existsSync(target)) {
    res.writeHead(503, { 'content-type': 'text/plain' });
    res.end('Argus UI is not built.');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(target)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(target).pipe(res);
}
