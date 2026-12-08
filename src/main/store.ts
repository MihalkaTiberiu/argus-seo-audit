import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AuditReport, AuditState, Project, Settings } from '../shared/types';

export const DEFAULT_SETTINGS: Settings = {
  apiPort: 47321,
  apiToken: '',
  outboxDir: '',
  maxPages: 500,
  delayMs: 700,
  xaiModel: 'grok-4.7',
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'qwen3:8b',
  userAgent: 'ArgusBot/1.0 (personal SEO audit; respects robots.txt)',
};

export class Store {
  constructor(private dataDir: string) {
    fs.mkdirSync(this.auditDir(), { recursive: true });
  }

  private file(name: string): string {
    return path.join(this.dataDir, name);
  }

  private auditDir(): string {
    return path.join(this.dataDir, 'audits');
  }

  settings(): Settings {
    const file = this.file('settings.json');
    let current: Partial<Settings> = {};
    if (fs.existsSync(file)) {
      try {
        current = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Settings>;
      } catch {
        current = {};
      }
    }
    const settings: Settings = { ...DEFAULT_SETTINGS, ...current, apiToken: current.apiToken || crypto.randomBytes(24).toString('hex') };
    if (!current.apiToken) this.saveSettings(settings);
    return settings;
  }

  saveSettings(settings: Settings): void {
    const next: Settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      apiPort: clamp(Number(settings.apiPort) || 47321, 1024, 65535),
      maxPages: clamp(Number(settings.maxPages) || 500, 1, 500),
      delayMs: clamp(Number(settings.delayMs) || 700, 200, 10000),
      apiToken: settings.apiToken || crypto.randomBytes(24).toString('hex'),
      xaiModel: settings.xaiModel?.trim() || 'grok-4.7',
      ollamaUrl: settings.ollamaUrl?.trim() || DEFAULT_SETTINGS.ollamaUrl,
      ollamaModel: settings.ollamaModel?.trim() || 'qwen3:8b',
    };
    fs.writeFileSync(this.file('settings.json'), JSON.stringify(next, null, 2));
  }

  projects(): Project[] {
    const file = this.file('projects.json');
    if (!fs.existsSync(file)) return [];
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Project[];
      return Array.isArray(data) ? data.map(migrateProject) : [];
    } catch {
      return [];
    }
  }

  saveProject(project: Project): Project {
    const all = this.projects().filter((p) => p.id !== project.id);
    const next: Project = {
      ...project,
      platform: project.platform === 'wordpress' ? 'wordpress' : 'other',
      competitors: (project.competitors || []).map((c) => c.trim()).filter(Boolean).slice(0, 5),
      targetKeywords: project.targetKeywords.map((k) => k.trim()).filter(Boolean).slice(0, 20),
      updatedAt: new Date().toISOString(),
    };
    all.unshift(next);
    fs.writeFileSync(this.file('projects.json'), JSON.stringify(all, null, 2));
    return next;
  }

  deleteProject(id: string): void {
    fs.writeFileSync(this.file('projects.json'), JSON.stringify(this.projects().filter((p) => p.id !== id), null, 2));
    const dir = path.join(this.auditDir(), id);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  saveAudit(state: AuditState): void {
    const dir = path.join(this.auditDir(), state.projectId);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${state.id}.json`), JSON.stringify(state));
  }

  getAudit(projectId: string, id: string): AuditState | null {
    const file = path.join(this.auditDir(), projectId, `${id}.json`);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as AuditState;
    } catch {
      return null;
    }
  }

  listAudits(projectId: string): { id: string; startedAt: string; finishedAt?: string; status: string; scores?: AuditReport['scores'] }[] {
    const dir = path.join(this.auditDir(), projectId);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        try {
          const state = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as AuditState;
          return { id: state.id, startedAt: state.startedAt, finishedAt: state.finishedAt, status: state.status, scores: state.report?.scores };
        } catch {
          return null;
        }
      })
      .filter((row): row is NonNullable<typeof row> => !!row)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  latestReport(projectId?: string): { projectId: string; report: AuditReport } | null {
    const projects = projectId ? this.projects().filter((p) => p.id === projectId) : this.projects();
    let best: { projectId: string; report: AuditReport } | null = null;
    for (const project of projects) {
      for (const summary of this.listAudits(project.id)) {
        if (summary.status !== 'complete') continue;
        const state = this.getAudit(project.id, summary.id);
        if (!state?.report) continue;
        if (!best || state.report.finishedAt > best.report.finishedAt) best = { projectId: project.id, report: state.report };
      }
    }
    return best;
  }
}

function migrateProject(raw: Project & { platform?: string }): Project {
  return {
    ...raw,
    platform: raw.platform === 'wordpress' ? 'wordpress' : 'other',
    competitors: Array.isArray(raw.competitors) ? raw.competitors : [],
    targetKeywords: Array.isArray(raw.targetKeywords) ? raw.targetKeywords : [],
    country: raw.country || '',
    gscProperty: raw.gscProperty || '',
    name: raw.name || 'Site',
    url: raw.url || '',
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}
