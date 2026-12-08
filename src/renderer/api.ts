import type { AuditReport, AuditState, Project, Settings } from '../shared/types';

let token = '';

export interface Session {
  token: string;
  port: number;
  encryption: boolean;
  encryptionNote: string;
}

async function parse(res: Response): Promise<any> {
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export async function boot(): Promise<Session> {
  const res = await fetch('/api/v1/session');
  const data = await parse(res);
  token = data.token;
  return data;
}

function call(path: string, opts: RequestInit = {}) {
  return fetch(path, {
    ...opts,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...(opts.headers || {}),
    },
  }).then(parse);
}

export const api = {
  settings: () => call('/api/v1/settings') as Promise<Settings & { encryption: boolean; encryptionNote: string }>,
  saveSettings: (body: Partial<Settings>) => call('/api/v1/settings', { method: 'PUT', body: JSON.stringify(body) }),
  rotateToken: () => call('/api/v1/settings/token', { method: 'POST' }) as Promise<{ apiToken: string }>,
  secrets: () => call('/api/v1/secrets') as Promise<Record<string, boolean>>,
  saveSecret: (name: string, value: string) => call('/api/v1/secrets', { method: 'PUT', body: JSON.stringify({ name, value }) }),
  projects: () => call('/api/v1/projects').then((d) => d.projects as Project[]),
  saveProject: (project: Partial<Project>) =>
    call(project.id ? `/api/v1/projects/${project.id}` : '/api/v1/projects', {
      method: project.id ? 'PUT' : 'POST',
      body: JSON.stringify(project),
    }) as Promise<Project>,
  deleteProject: (id: string) => call(`/api/v1/projects/${id}`, { method: 'DELETE' }),
  suggest: (id: string) => call(`/api/v1/projects/${id}/suggest-competitors`, { method: 'POST' }),
  discover: (url: string) => call('/api/v1/discover', { method: 'POST', body: JSON.stringify({ url }) }) as Promise<{
    name: string;
    url: string;
    platform: 'wordpress' | 'other';
    seoPlugin: string | null;
    sitemap: boolean;
    keywords: string[];
    language: string;
    country: string;
    notes: string[];
    competitors: { domain: string; appearances: number }[];
    competitorNote: string;
  }>,
  startAudit: (body: { projectId?: string; url?: string; name?: string; platform?: string; maxPages?: number }) =>
    call('/api/v1/audit', { method: 'POST', body: JSON.stringify(body) }) as Promise<{ auditId: string; projectId: string; status: string }>,
  audit: (id: string) => call(`/api/v1/audits/${id}`) as Promise<AuditState>,
  cancel: (id: string) => call(`/api/v1/audits/${id}/cancel`, { method: 'POST', body: '{}' }),
  audits: (projectId: string) => call(`/api/v1/projects/${projectId}/audits`).then((d) => d.audits as { id: string; startedAt: string; status: string; scores?: AuditReport['scores'] }[]),
  latest: (projectId?: string) => call(`/api/v1/reports/latest?soft=1${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`) as Promise<AuditReport | null>,
  text: async (path: string) => {
    const res = await fetch(path, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Download failed');
    return res.text();
  },
  review: (projectId: string) => call('/api/v1/grok/review', { method: 'POST', body: JSON.stringify({ projectId }) }) as Promise<{ source: string; text: string }>,
  outbox: (projectId: string) => call('/api/v1/grok/outbox', { method: 'POST', body: JSON.stringify({ projectId }) }),
  ollama: () => call('/api/v1/ollama/test', { method: 'POST', body: '{}' }) as Promise<{ ok: boolean; url: string; model: string }>,
  gscConnect: () => call('/api/v1/gsc/connect', { method: 'POST', body: '{}' }) as Promise<{ sites: string[] }>,
  gscSites: () => call('/api/v1/gsc/sites') as Promise<{ sites: string[] }>,
};

export async function copyText(text: string) {
  if (window.argusDesktop?.copy) {
    await window.argusDesktop.copy(text);
    return;
  }
  await navigator.clipboard.writeText(text);
}

declare global {
  interface Window {
    argusDesktop?: {
      pickFolder: () => Promise<string>;
      copy: (text: string) => Promise<boolean>;
    };
  }
}
