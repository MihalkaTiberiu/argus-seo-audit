import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AuditReport, AuditState, Project } from '../shared/types';
import { api, boot, copyText } from './api';
import { ActionsView, AioView, GapsView, HistoryView, IssuesView, KeywordsView, LinksView, Overview, PagesView, ProjectsView, SettingsView } from './views';

const NAV = [
  ['overview', 'Overview'],
  ['issues', 'Issues'],
  ['pages', 'Pages'],
  ['aio', 'AI search'],
  ['keywords', 'Keywords'],
  ['links', 'Links'],
  ['gaps', 'Gaps'],
  ['actions', 'Actions'],
  ['history', 'History'],
  ['projects', 'Projects'],
  ['settings', 'Settings'],
] as const;

type View = (typeof NAV)[number][0];

function formatEta(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${Math.max(1, seconds)} seconds`;
  return `${Math.round(seconds / 60)} min`;
}

export function App() {
  const [ready, setReady] = useState(false);
  const [encryptionNote, setEncryptionNote] = useState('');
  const [view, setView] = useState<View>('projects');
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string>('');
  const [report, setReport] = useState<AuditReport | null>(null);
  const [audit, setAudit] = useState<AuditState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState('');
  const [busy, setBusy] = useState('');

  const project = projects.find((p) => p.id === projectId) || null;

  const refreshProjects = useCallback(async () => {
    const list = await api.projects();
    setProjects(list);
    setProjectId((current) => current || list[0]?.id || '');
    return list;
  }, []);

  useEffect(() => {
    boot()
      .then(async (session) => {
        setEncryptionNote(session.encryptionNote);
        await refreshProjects();
        setReady(true);
      })
      .catch((err) => setError(err.message));
  }, [refreshProjects]);

  useEffect(() => {
    if (!projectId) return;
    api.latest(projectId).then((next) => setReport(next && next.version ? next : null)).catch(() => setReport(null));
  }, [projectId]);

  useEffect(() => {
    if (!audit || audit.status !== 'running') return;
    const timer = setInterval(() => {
      api.audit(audit.id).then((next) => {
        setAudit(next);
        if (next.report) setReport(next.report);
        if (next.status === 'failed') setError(next.error || 'Audit failed');
      }).catch((err) => setError(err.message));
    }, 900);
    return () => clearInterval(timer);
  }, [audit?.id, audit?.status]);

  const run = async () => {
    if (!project) return;
    setError('');
    setBusy('audit');
    try {
      const started = await api.startAudit({ projectId: project.id });
      const state = await api.audit(started.auditId);
      setAudit(state);
      setView('overview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start');
    } finally {
      setBusy('');
    }
  };

  const exportText = async (kind: 'md' | 'grok') => {
    if (!project) return;
    const path = kind === 'grok' ? `/api/v1/reports/latest.grok.md?projectId=${project.id}` : `/api/v1/reports/latest.md?projectId=${project.id}`;
    const text = await api.text(path);
    const blob = new Blob([text], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = kind === 'grok' ? 'argus-brief.md' : 'argus-report.md';
    a.click();
  };

  const bars = useMemo(() => {
    if (!report) return [];
    const counts = new Map<string, number>();
    for (const issue of report.issues) counts.set(issue.category, (counts.get(issue.category) || 0) + 1);
    return [...counts.entries()].map(([label, value]) => ({ label, value }));
  }, [report]);

  if (!ready) {
    return <div className="grid h-full place-items-center text-mute">{error || 'Opening Argus…'}</div>;
  }

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-ink/80 px-3 py-4">
        <div className="flex items-center gap-2 px-2">
          <img src="/icon.png" alt="" className="h-9 w-9 rounded-xl" />
          <div>
            <div className="font-display text-xl leading-none">Argus</div>
            <div className="mt-1 text-[11px] uppercase tracking-[0.16em] text-mute">Search & answers</div>
          </div>
        </div>
        <nav className="mt-6 space-y-1">
          {NAV.map(([id, label]) => (
            <button
              key={id}
              onClick={() => setView(id)}
              className={`block w-full rounded-xl px-3 py-2 text-left text-sm ${view === id ? 'bg-panel text-gold' : 'text-mute hover:bg-panel/60 hover:text-paper'}`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="mt-auto px-2 text-xs text-mute">Data stays next to Argus.exe</div>
      </aside>
      <main className="min-w-0 flex-1 overflow-auto">
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-[#14160f]/90 px-6 py-3 backdrop-blur">
          <label className="min-w-0 flex-1 text-sm">
            <span className="sr-only">Project</span>
            <select
              className="w-full max-w-md rounded-xl border border-line bg-ink px-3 py-2 text-paper"
              value={projectId}
              onChange={(event) => {
                const value = event.target.value;
                if (value === '__new') {
                  setProjectId('');
                  setView('projects');
                  return;
                }
                setProjectId(value);
              }}
            >
              <option value="">{projects.length ? 'Select a project' : 'No project yet'}</option>
              {projects.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.url.replace(/^https?:\/\//, '')}</option>)}
              <option value="__new">New project</option>
            </select>
            <span className="mt-1 block truncate text-xs text-mute">{project ? `${project.name} · ${project.url}` : 'Read a domain, edit the fields, then run the audit.'}</span>
          </label>
          {project && (
            <>
              <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => setView('projects')}>Rename</button>
              <button className="rounded-xl border border-coral/40 px-3 py-2 text-sm text-coral" onClick={() => { if (confirm(`Delete ${project.name}? Saved audits for it are removed.`)) api.deleteProject(project.id).then(async () => { setProjectId(''); setReport(null); await refreshProjects(); }).catch((err) => setError(err.message)); }}>Delete</button>
            </>
          )}
          <button className="rounded-xl bg-gold px-3 py-2 text-sm font-medium text-ink disabled:opacity-40" disabled={!project || busy === 'audit' || audit?.status === 'running'} onClick={run}>
            {audit?.status === 'running' ? 'Auditing…' : 'Run audit'}
          </button>
          {audit?.status === 'running' && (
            <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => api.cancel(audit.id)}>
              Cancel
            </button>
          )}
          <button className="rounded-xl border border-line px-3 py-2 text-sm" disabled={!report} onClick={() => exportText('md').catch((e) => setError(e.message))}>
            Export Markdown
          </button>
          <button
            className="rounded-xl border border-line px-3 py-2 text-sm"
            disabled={!report || !project}
            onClick={() => project && api.text(`/api/v1/reports/latest.grok.md?projectId=${project.id}`).then(copyText).then(() => setNotice('Grok brief copied.')).catch((e) => setError(e.message))}
          >
            Copy Grok brief
          </button>
        </header>
        {(error || notice || (audit?.status === 'running')) && (
          <div className="space-y-2 px-6 pt-4">
            {error && <div className="rounded-xl border border-coral/40 bg-coral/10 px-3 py-2 text-sm text-coral">{error}</div>}
            {notice && <div className="rounded-xl border border-teal/40 bg-teal/10 px-3 py-2 text-sm text-teal">{notice}</div>}
            {audit?.status === 'running' && (
              <div className="rounded-xl border border-line bg-panel px-3 py-3 text-sm">
                <div className="flex justify-between text-mute">
                  <span>{audit.progress.message}</span>
                  {audit.progress.total ? <span>{audit.progress.current || 0} / {audit.progress.total}</span> : null}
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink">
                  <div className="h-full rounded-full bg-gold transition-all" style={{ width: audit.progress.total ? `${Math.min(100, ((audit.progress.current || 0) / audit.progress.total) * 100)}%` : '18%' }} />
                </div>
                {typeof audit.progress.etaMs === 'number' && audit.progress.etaMs > 0 && (
                  <p className="mt-2 text-xs text-mute">About {formatEta(audit.progress.etaMs)} left. Estimated from the pages still to fetch times the pause between requests. Keyword and result lookups add more time after the crawl.</p>
                )}
              </div>
            )}
          </div>
        )}
        <div className="px-6 py-5">
          {view === 'projects' && (
            <ProjectsView
              projects={projects}
              project={project}
              onSelect={setProjectId}
              onSaved={async (saved) => {
                await refreshProjects();
                setProjectId(saved.id);
                setNotice('Project saved.');
              }}
              onDeleted={async () => {
                setProjectId('');
                setReport(null);
                await refreshProjects();
              }}
              onError={setError}
            />
          )}
          {view === 'overview' && <Overview report={report} bars={bars} review={review} busy={busy} onReview={async () => {
            if (!project) return;
            setBusy('review');
            setError('');
            try {
              const result = await api.review(project.id);
              setReview(`${result.source === 'xai' ? 'Grok' : 'Local model'} says:\n\n${result.text}`);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Review failed');
            } finally {
              setBusy('');
            }
          }} onOutbox={async () => {
            if (!project) return;
            try {
              const result = await api.outbox(project.id);
              setNotice(`Saved to ${result.directory}`);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Outbox failed');
            }
          }} onCsv={async (kind) => {
            if (!project) return;
            const text = await api.text(`/api/v1/reports/latest.${kind}.csv?projectId=${project.id}`);
            const blob = new Blob([text], { type: 'text/csv' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `argus-${kind}.csv`;
            a.click();
          }} onJson={async () => {
            if (!report) return;
            const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'argus-report.json';
            a.click();
          }} />}
          {view === 'issues' && <IssuesView report={report} />}
          {view === 'pages' && <PagesView report={report} />}
          {view === 'aio' && <AioView report={report} />}
          {view === 'keywords' && <KeywordsView report={report} />}
          {view === 'links' && <LinksView report={report} />}
          {view === 'gaps' && <GapsView report={report} />}
          {view === 'actions' && <ActionsView report={report} />}
          {view === 'history' && (
            <HistoryView
              projectId={projectId}
              onOpen={async (id) => {
                const state = await api.audit(id);
                if (state.report) {
                  setReport(state.report);
                  setView('overview');
                }
              }}
            />
          )}
          {view === 'settings' && <SettingsView encryptionNote={encryptionNote} onNotice={setNotice} onError={setError} />}
        </div>
      </main>
    </div>
  );
}
