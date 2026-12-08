import crypto from 'node:crypto';
import type { AuditState, Project } from '../shared/types';
import { runAudit } from '../core/audit';
import { draftWithModel } from './ai';
import { gscReport } from './gsc-auth';
import type { SecretBox } from './secrets';
import type { Store } from './store';

export class Runner {
  private jobs = new Map<string, { state: AuditState; abort: AbortController }>();

  constructor(
    private store: Store,
    private secrets: SecretBox,
  ) {}

  get(projectId: string, id: string): AuditState | null {
    const live = [...this.jobs.values()].find((job) => job.state.id === id && job.state.projectId === projectId);
    if (live) return live.state;
    return this.store.getAudit(projectId, id);
  }

  find(id: string): AuditState | null {
    for (const job of this.jobs.values()) if (job.state.id === id) return job.state;
    for (const project of this.store.projects()) {
      const state = this.store.getAudit(project.id, id);
      if (state) return state;
    }
    return null;
  }

  start(project: Project, opts?: { maxPages?: number; enrich?: boolean }): AuditState {
    const running = [...this.jobs.values()].find((job) => job.state.projectId === project.id && job.state.status === 'running');
    if (running) return running.state;
    const settings = this.store.settings();
    const id = 'aud_' + crypto.randomBytes(6).toString('hex');
    const state: AuditState = {
      id,
      projectId: project.id,
      status: 'running',
      startedAt: new Date().toISOString(),
      progress: { phase: 'start', message: 'Starting the audit' },
    };
    const abort = new AbortController();
    this.jobs.set(id, { state, abort });
    this.store.saveAudit(state);
    const previous = this.store.latestReport(project.id)?.report ?? null;
    void this.execute(project, state, abort, previous, opts).catch((err) => {
      state.status = abort.signal.aborted ? 'cancelled' : 'failed';
      state.error = err instanceof Error ? err.message : 'Audit failed';
      state.finishedAt = new Date().toISOString();
      this.store.saveAudit(state);
    });
    return state;
  }

  cancel(id: string): void {
    const job = this.jobs.get(id);
    if (!job) return;
    job.abort.abort();
    job.state.status = 'cancelled';
    job.state.finishedAt = new Date().toISOString();
    job.state.progress = { phase: 'cancelled', message: 'Cancelled' };
    this.store.saveAudit(job.state);
  }

  private async execute(project: Project, state: AuditState, abort: AbortController, previous: AuditState['report'] | null, opts?: { maxPages?: number; enrich?: boolean }) {
    const settings = this.store.settings();
    const report = await runAudit(
      {
        id: state.id,
        projectId: project.id,
        name: project.name,
        url: project.url,
        platform: project.platform,
        competitors: project.competitors,
        targetKeywords: project.targetKeywords,
        country: project.country || 'US',
        maxPages: opts?.maxPages || settings.maxPages,
        delayMs: settings.delayMs,
        competitorPages: 8,
        userAgent: settings.userAgent,
        enrich: opts?.enrich !== false,
        psiKey: this.secrets.get('psi'),
        previous: previous ?? null,
      },
      {
        signal: abort.signal,
        onProgress: (progress) => {
          state.progress = progress;
          if (progress.phase === 'crawl' && (progress.current ?? 0) % 10 === 0) this.store.saveAudit(state);
        },
        gsc: this.secrets.has('gscRefresh') && project.gscProperty ? () => gscReport(this.secrets, project.gscProperty) : null,
        ai: (system, user) => draftWithModel(system, user, this.store.settings(), this.secrets),
      },
    );
    if (abort.signal.aborted) {
      state.status = 'cancelled';
      state.finishedAt = new Date().toISOString();
      this.store.saveAudit(state);
      return;
    }
    state.status = 'complete';
    state.finishedAt = report.finishedAt;
    state.report = report;
    state.progress = { phase: 'done', message: 'Audit complete' };
    this.store.saveAudit(state);
  }
}
