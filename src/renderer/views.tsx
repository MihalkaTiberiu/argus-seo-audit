import { useEffect, useMemo, useState } from 'react';
import type { AuditReport, Platform, Project } from '../shared/types';
import { api } from './api';
import { Bars, Empty, Field, Pill, ScoreRing, inputClass } from './ui';

export function ProjectsView({
  projects,
  project,
  onSelect,
  onSaved,
  onDeleted,
  onError,
}: {
  projects: Project[];
  project: Project | null;
  onSelect: (id: string) => void;
  onSaved: (project: Project) => Promise<void>;
  onDeleted: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState(() => blank(project));
  const [creating, setCreating] = useState(!project);
  const [hints, setHints] = useState<{ domain: string; appearances: number }[]>([]);
  const [lookupNotes, setLookupNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    if (!creating) setForm(blank(project));
  }, [project?.id, creating]);

  const save = async () => {
    setBusy('save');
    try {
      const saved = await api.saveProject({
        ...form,
        id: creating ? undefined : project?.id,
        competitors: splitLines(form.competitorsText),
        targetKeywords: splitComma(form.keywordsText),
      });
      setCreating(false);
      await onSaved(saved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
      <div className="space-y-2">
        <button className="w-full rounded-xl border border-dashed border-line px-3 py-2 text-left text-sm text-gold" onClick={() => { setCreating(true); onSelect(''); setForm(blank(null)); }}>
          New site
        </button>
        {projects.map((item) => (
          <button key={item.id} onClick={() => { setCreating(false); onSelect(item.id); }} className={`block w-full rounded-xl px-3 py-2 text-left ${!creating && item.id === project?.id ? 'bg-panel text-paper' : 'text-mute hover:bg-panel/50'}`}>
            <div className="truncate text-sm">{item.name}</div>
            <div className="truncate text-xs">{item.platform}</div>
          </button>
        ))}
        {!projects.length && <p className="px-1 text-sm text-mute">No sites yet.</p>}
      </div>
      <div className="rounded-2xl border border-line bg-panel p-5">
        <h2 className="font-display text-3xl">{project ? 'Edit site' : 'Add a site'}</h2>
        <p className="mt-1 max-w-2xl text-sm text-mute">Enter a domain and read the site first. Argus fills the name, platform, plugin, sitemap, seed queries, language, and competitors. Edit any of it before you run the audit.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <Field label="Name"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Site URL">
            <div className="flex gap-2">
              <input className={inputClass} placeholder="https://example.com" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
              <button
                className="shrink-0 rounded-xl border border-line px-3 text-sm disabled:opacity-50"
                disabled={!form.url || busy === 'read'}
                onClick={async () => {
                  setBusy('read');
                  setLookupNotes([]);
                  try {
                    const found = await api.discover(form.url);
                    setForm((current) => ({
                      ...current,
                      name: found.name || current.name,
                      url: found.url || current.url,
                      platform: found.platform,
                      country: found.country || current.country,
                      keywordsText: found.keywords.join(', '),
                      competitorsText: found.competitors.map((item) => item.domain).join('\n'),
                    }));
                    setHints(found.competitors);
                    setLookupNotes([...found.notes, found.sitemap ? 'A sitemap is listed in robots.txt.' : 'No sitemap was listed in robots.txt.', found.language ? `Language: ${found.language}.` : 'No language was set on the homepage.', found.competitorNote]);
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Could not read that site');
                  } finally {
                    setBusy('');
                  }
                }}
              >
                {busy === 'read' ? 'Reading…' : 'Read site'}
              </button>
            </div>
          </Field>
          <Field label="Platform">
            <select className={inputClass} value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value as Platform })}>
              <option value="wordpress">WordPress</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Country for Trends"><input className={inputClass} placeholder="From the page language, or blank" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} /></Field>
          <Field label="Target keywords, comma separated"><input className={inputClass} value={form.keywordsText} onChange={(e) => setForm({ ...form, keywordsText: e.target.value })} /></Field>
          <Field label="Search Console property"><input className={inputClass} placeholder="https://example.com/ or sc-domain:example.com" value={form.gscProperty} onChange={(e) => setForm({ ...form, gscProperty: e.target.value })} /></Field>
        </div>
        <Field label="Competitors, one per line, up to 5">
          <textarea className={`${inputClass} mt-1.5 min-h-28`} value={form.competitorsText} onChange={(e) => setForm({ ...form, competitorsText: e.target.value })} />
        </Field>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="rounded-xl bg-gold px-4 py-2 text-sm font-medium text-ink disabled:opacity-50" disabled={busy === 'save'} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save project'}</button>
          <button
            className="rounded-xl border border-line px-4 py-2 text-sm disabled:opacity-50"
            disabled={!project || busy === 'suggest'}
            onClick={async () => {
              if (!project) return;
              setBusy('suggest');
              try {
                const result = await api.suggest(project.id);
                setHints(result.competitors || []);
                if (!result.competitors?.length) onError(result.note || 'No suggestions.');
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Suggest failed');
              } finally {
                setBusy('');
              }
            }}
          >
            {busy === 'suggest' ? 'Looking at results…' : 'Suggest competitors'}
          </button>
          {project && <button className="rounded-xl border border-coral/40 px-4 py-2 text-sm text-coral" onClick={() => api.deleteProject(project.id).then(onDeleted).catch((err) => onError(err.message))}>Delete</button>}
        </div>
        {!!lookupNotes.length && <ul className="mt-4 space-y-1 text-sm text-mute">{lookupNotes.map((note) => <li key={note}>{note}</li>)}</ul>}
        {!!hints.length && (
          <div className="mt-4 space-y-2">
            <p className="text-sm text-mute">Seen most often in the sampled results. Add the ones that are real rivals.</p>
            {hints.map((hint) => (
              <button key={hint.domain} className="mr-2 rounded-full border border-line px-3 py-1 text-sm" onClick={() => setForm((f) => ({ ...f, competitorsText: [...new Set([...splitLines(f.competitorsText), hint.domain])].slice(0, 5).join('\n') }))}>
                {hint.domain} · {hint.appearances}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function Overview({
  report,
  bars,
  review,
  busy,
  onReview,
  onOutbox,
  onCsv,
  onJson,
}: {
  report: AuditReport | null;
  bars: { label: string; value: number }[];
  review: string;
  busy: string;
  onReview: () => void;
  onOutbox: () => void;
  onCsv: (kind: 'issues' | 'pages') => void;
  onJson: () => void;
}) {
  if (!report) return <Empty title="No audit yet" body="Save a project and run an audit. The first run crawls the site, then asks Google and Bing for suggestions and reads public result pages. It works with no API key." />;
  const delta = report.compare;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 lg:grid-cols-3">
        <ScoreRing value={report.scores.technical} label="Technical" tone="paper" />
        <ScoreRing value={report.scores.aio} label="AI search" tone="teal" />
        <ScoreRing value={report.scores.overall} label="Overall" tone="gold" />
      </div>
      <p className="text-sm text-mute">Technical is the average of indexable pages after the penalties from this crawl. AI-search is the average of per-page signals, then adjusted for llms.txt, AI crawlers, about, contact, and author. Overall is 55% technical and 45% AI-search. Source: this audit, not a third-party score.</p>
      {delta && (
        <p className="text-sm text-mute">
          Since {new Date(delta.previousAt).toLocaleString()}: technical {signed(delta.technical)}, AI search {signed(delta.aio)}, overall {signed(delta.overall)}. {delta.resolved.length} issue groups cleared, {delta.appeared.length} new.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-panel p-4">
          <h3 className="font-display text-xl">What turned up</h3>
          <div className="mt-3"><Bars rows={bars} /></div>
        </section>
        <section className="rounded-2xl border border-line bg-panel p-4">
          <h3 className="font-display text-xl">Next actions</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {report.actions.slice(0, 5).map((action) => (
              <li key={action.id} className="flex items-start justify-between gap-3">
                <span>{action.title}</span>
                <Pill tone={action.bucket === 'quick' ? 'gold' : action.bucket === 'strategic' ? 'coral' : 'mute'}>{action.bucket === 'quick' ? 'Quick win' : action.bucket === 'week' ? 'This week' : 'Strategic'}</Pill>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <section className="rounded-2xl border border-line bg-panel p-4 text-sm text-mute">
        {report.notes.map((note) => <p key={note} className="mb-2">{note}</p>)}
        <p>Crawled {report.crawl.pagesCrawled} pages · robots.txt {report.crawl.robotsFound ? 'found' : 'missing'} · sitemap {report.crawl.sitemapFound ? `${report.crawl.sitemapCount} URLs` : 'missing'} · llms.txt {report.crawl.llmsFound ? 'found' : 'missing'}</p>
      </section>
      <div className="flex flex-wrap gap-2">
        <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={onJson}>JSON</button>
        <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => onCsv('issues')}>CSV issues</button>
        <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => onCsv('pages')}>CSV pages</button>
        <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={onOutbox}>Save to outbox</button>
        <button className="rounded-xl bg-gold px-3 py-2 text-sm font-medium text-ink disabled:opacity-50" disabled={busy === 'review'} onClick={onReview}>{busy === 'review' ? 'Asking…' : 'Ask Grok or local model'}</button>
      </div>
      {review && <pre className="whitespace-pre-wrap rounded-2xl border border-line bg-ink p-4 text-sm leading-relaxed">{review}</pre>}
    </div>
  );
}

export function IssuesView({ report }: { report: AuditReport | null }) {
  const [q, setQ] = useState('');
  const [severity, setSeverity] = useState('all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState('severity');
  const rows = useMemo(() => {
    if (!report) return [];
    const rank = { high: 0, medium: 1, low: 2, info: 3 };
    return report.issues
      .filter((issue) => (severity === 'all' || issue.severity === severity) && (category === 'all' || issue.category === category) && `${issue.title} ${issue.detail} ${issue.code}`.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => sort === 'urls' ? b.urls.length - a.urls.length : rank[a.severity] - rank[b.severity] || b.urls.length - a.urls.length);
  }, [report, q, severity, category, sort]);
  if (!report) return <Empty title="No issues yet" body="Run an audit to fill this table. Each row is one finding, and the URL count is the number of addresses in that finding." />;
  const categories = [...new Set(report.issues.map((issue) => issue.category))];
  return (
    <div className="space-y-3">
      <div className="grid gap-2 md:grid-cols-4">
        <input className={inputClass} placeholder="Filter issues" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={inputClass} aria-label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="all">All severities</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
          <option value="info">Info</option>
        </select>
        <select className={inputClass} aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">All categories</option>
          {categories.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select className={inputClass} aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="severity">Sort by severity</option>
          <option value="urls">Sort by URL count</option>
        </select>
      </div>
      <p className="text-sm text-mute">{rows.length} findings. The URL count is the number of addresses stored for that finding, the same list exported in the brief.</p>
      <div className="overflow-auto rounded-2xl border border-line">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-panel text-mute"><tr><th className="px-3 py-2">Issue</th><th>Severity</th><th>URLs</th><th>What was measured</th></tr></thead>
          <tbody>
            {rows.map((issue) => (
              <tr key={issue.id} className="border-t border-line align-top">
                <td className="px-3 py-2">
                  <div>{issue.title}</div>
                  <div className="mt-1 text-xs text-mute">{plainIssue(issue.code)}</div>
                </td>
                <td className="px-3 py-2"><Pill tone={issue.severity === 'high' ? 'coral' : issue.severity === 'medium' ? 'gold' : 'mute'}>{issue.severity}</Pill></td>
                <td className="px-3 py-2">{issue.urls.length}</td>
                <td className="max-w-xl whitespace-pre-wrap px-3 py-2 text-mute">{issue.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PagesView({ report }: { report: AuditReport | null }) {
  const [q, setQ] = useState('');
  if (!report) return <Empty title="No pages yet" body="The crawl fills this table. Files such as documents and images are listed separately and are not scored." />;
  const rows = report.pages.filter((page) => `${page.url} ${page.title}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <input className={`${inputClass} mb-3`} placeholder="Filter pages" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-auto rounded-2xl border border-line">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="bg-panel text-mute"><tr><th className="px-3 py-2">URL</th><th>Status</th><th title="Words in the main text after nav, footer, and sidebar are removed">Main-text words</th><th>Depth</th><th>Technical</th><th>AI</th><th title="Links from other crawled pages on this site">Inlinks</th></tr></thead>
          <tbody>
            {rows.map((page) => (
              <tr key={page.url} className="border-t border-line">
                <td className="max-w-md truncate px-3 py-2" title={page.title}>{page.url}</td>
                <td className="px-3 py-2">{page.status}</td>
                <td className="px-3 py-2">{page.wordCount}</td>
                <td className="px-3 py-2">{page.depth ?? '—'}</td>
                <td className="px-3 py-2">{page.technicalScore}</td>
                <td className="px-3 py-2">{page.aioScore}</td>
                <td className="px-3 py-2">{page.inlinks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!report.linkedFiles?.length && (
        <section className="mt-4">
          <h3 className="font-display text-xl">Linked files</h3>
          <p className="text-sm text-mute">Not audited as pages. Count: {report.linkedFiles.length}, from links and non-HTML responses.</p>
          <ul className="mt-2 text-sm">{report.linkedFiles.map((file) => <li key={file.url}>{file.url} <span className="text-mute">{file.contentType || 'file'}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

export function AioView({ report }: { report: AuditReport | null }) {
  if (!report) return <Empty title="No AI-search score yet" body="Argus scores llms.txt, AI crawler access, schema, authorship, dates, question headings, and citations." />;
  const worst = [...report.aio.pages].sort((a, b) => a.score - b.score).slice(0, 12);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        {report.aio.siteSignals.map((signal) => (
          <div key={signal.key} className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between"><h3 className="font-display text-xl">{signal.key}</h3><Pill tone={signal.ok ? 'teal' : 'coral'}>{signal.ok ? 'In place' : 'Missing'}</Pill></div>
            <p className="mt-2 text-sm text-mute">{signal.note}</p>
          </div>
        ))}
      </div>
      <div className="overflow-auto rounded-2xl border border-line">
        <table className="w-full text-left text-sm">
          <thead className="bg-panel text-mute"><tr><th className="px-3 py-2">Bot</th><th>Status</th><th>Note</th></tr></thead>
          <tbody>
            {report.aio.aiCrawlers.map((bot) => (
              <tr key={bot.bot} className="border-t border-line"><td className="px-3 py-2">{bot.bot}</td><td className="px-3 py-2">{bot.status}</td><td className="px-3 py-2 text-mute">{bot.detail}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="font-display text-xl">Lowest page scores</h3>
      <ul className="space-y-2 text-sm">
        {worst.map((page) => (
          <li key={page.url} className="rounded-xl border border-line px-3 py-2">
            <div className="flex justify-between gap-3"><span className="truncate">{page.url}</span><span>{page.score}</span></div>
            <div className="text-mute">{page.missing.slice(0, 4).join(' · ') || 'No missing signals'}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function KeywordsView({ report }: { report: AuditReport | null }) {
  if (!report) return <Empty title="No keyword pass yet" body="A full audit reads Google and Bing autocomplete, then a sample of public result pages. Difficulty is labeled as an estimate. Volumes are never invented." />;
  return (
    <div className="space-y-4">
      {report.keywords.notes.map((note) => <p key={note} className="text-sm text-mute">{note}</p>)}
      <div className="overflow-auto rounded-2xl border border-line">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-panel text-mute"><tr><th className="px-3 py-2">Query</th><th>Estimate</th><th>Band</th><th>You appear</th><th>Why</th></tr></thead>
          <tbody>
            {report.keywords.difficulty.map((row) => (
              <tr key={row.keyword} className="border-t border-line align-top">
                <td className="px-3 py-2">{row.keyword}</td>
                <td className="px-3 py-2">{row.score ?? '—'}</td>
                <td className="px-3 py-2">{row.band}</td>
                <td className="px-3 py-2">{row.youAppear ? 'yes' : 'no'}</td>
                <td className="px-3 py-2 text-mute">{row.reasons[0]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="font-display text-xl">Autocomplete</h3>
      <div className="flex flex-wrap gap-2">
        {report.keywords.suggestions.slice(0, 40).map((s) => <span key={s.source + s.text} className="rounded-full border border-line px-2 py-1 text-xs">{s.text} · {s.source}</span>)}
      </div>
      <p className="text-sm text-mute">{report.keywords.trends.available ? `Trends returned ${report.keywords.trends.points.length} relative-interest points for “${report.keywords.trends.keyword}”. That is not a volume.` : report.keywords.trends.reason}</p>
      {!!report.keywords.competitors.length && (
        <div>
          <h3 className="font-display text-xl">Domains in the sampled results</h3>
          <ul className="mt-2 text-sm">{report.keywords.competitors.map((c) => <li key={c.domain}>{c.domain} · {c.appearances} queries</li>)}</ul>
        </div>
      )}
    </div>
  );
}

export function LinksView({ report }: { report: AuditReport | null }) {
  if (!report) return <Empty title="No link pass yet" body="Free backlink data is partial. Argus uses Common Crawl’s public index and pages that mention your domain in Bing. It does not pretend to be Ahrefs." />;
  const links = report.backlinks;
  return (
    <div className="space-y-4">
      {links.notes.map((note) => <p key={note} className="text-sm text-mute">{note}</p>)}
      <section className="rounded-2xl border border-line bg-panel p-4 text-sm">
        <h3 className="font-display text-xl">Common Crawl</h3>
        <p className="mt-2 text-mute">Index {links.commonCrawl.index || 'unavailable'} · sample of your captured URLs: {links.commonCrawl.capturedUrls}. {links.commonCrawl.error || 'These are your pages, not sites that link to you.'}</p>
      </section>
      <div className="overflow-auto rounded-2xl border border-line">
        <table className="w-full text-left text-sm">
          <thead className="bg-panel text-mute"><tr><th className="px-3 py-2">Referring domain</th><th>Anchor</th><th>Rel</th><th>Checked</th></tr></thead>
          <tbody>
            {links.referringDomains.map((row) => (
              <tr key={row.exampleUrl} className="border-t border-line"><td className="px-3 py-2">{row.domain}<div className="text-xs text-mute">{row.exampleUrl}</div></td><td className="px-3 py-2">{row.anchor || '—'}</td><td className="px-3 py-2">{row.rel || '—'}</td><td className="px-3 py-2">{row.checkedAt ? row.checkedAt.slice(0, 10) : '—'}</td></tr>
            ))}
            {!links.referringDomains.length && <tr><td className="px-3 py-3 text-mute" colSpan={4}>No fetched page contained a link to this site.</td></tr>}
          </tbody>
        </table>
      </div>
      {!!links.brandMentions?.length && (
        <section>
          <h3 className="font-display text-xl">Brand mentions without a link</h3>
          <p className="text-sm text-mute">Outreach ideas. Competitor results for the brand name are not included.</p>
          <ul className="mt-2 text-sm">{links.brandMentions.map((row) => <li key={row.url}>{row.domain}: {row.url}</li>)}</ul>
        </section>
      )}
      <h3 className="font-display text-xl">Who you cite</h3>
      <ul className="text-sm">{links.outbound.map((row) => <li key={row.domain}>{row.domain} · {row.count}</li>)}</ul>
    </div>
  );
}

export function GapsView({ report }: { report: AuditReport | null }) {
  if (!report) return <Empty title="No gap pass yet" body="Gaps compare phrases and questions on competitor pages with your own. They are not search volumes." />;
  return (
    <div className="space-y-4">
      {report.gaps.notes.map((note) => <p key={note} className="text-sm text-mute">{note}</p>)}
      <div className="overflow-auto rounded-2xl border border-line">
        <table className="w-full text-left text-sm">
          <thead className="bg-panel text-mute"><tr><th className="px-3 py-2">Phrase</th><th>On competitors</th><th>On your pages</th></tr></thead>
          <tbody>
            {report.gaps.topics.map((topic) => <tr key={topic.phrase} className="border-t border-line"><td className="px-3 py-2">{topic.phrase}</td><td className="px-3 py-2">{topic.competitorCount}</td><td className="px-3 py-2">{topic.yourCount}</td></tr>)}
            {!report.gaps.topics.length && <tr><td className="px-3 py-3 text-mute" colSpan={3}>No competitor-only phrases in this crawl.</td></tr>}
          </tbody>
        </table>
      </div>
      <h3 className="font-display text-xl">Questions you do not head</h3>
      <ul className="space-y-1 text-sm">{report.gaps.questions.filter((q) => !q.covered).slice(0, 20).map((q) => <li key={q.question}>{q.question} <span className="text-mute">· {q.source}</span></li>)}</ul>
      <h3 className="font-display text-xl">Merge or update</h3>
      <ul className="space-y-2 text-sm">{report.gaps.merges.map((merge) => <li key={merge.keep + merge.redirect}>Keep {merge.keep}<br />Redirect {merge.redirect}<br /><span className="text-mute">{merge.why}</span></li>)}</ul>
    </div>
  );
}

export function ActionsView({ report }: { report: AuditReport | null }) {
  if (!report) return <Empty title="No plan yet" body="Actions are grouped into quick wins, this week, and strategic work. Each one has the URLs and a how-to, including Yoast or Rank Math when the site is WordPress." />;
  const groups = [
    ['quick', 'Quick wins'],
    ['week', 'This week'],
    ['strategic', 'Strategic'],
  ] as const;
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      {groups.map(([bucket, label]) => (
        <section key={bucket} className="space-y-3">
          <h3 className="font-display text-2xl">{label}</h3>
          {report.actions.filter((a) => a.bucket === bucket).map((action) => (
            <article key={action.id} className="rounded-2xl border border-line bg-panel p-4">
              <h4 className="font-medium">{action.title}</h4>
              <p className="mt-1 text-xs tracking-wide text-mute">Impact {action.impact} · effort {action.effort} · {action.affectedCount} {action.affectedCount === 1 ? 'URL' : 'URLs'}</p>
              <pre className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-paper/90">{action.howToFix}</pre>
            </article>
          ))}
          {!report.actions.some((a) => a.bucket === bucket) && <p className="text-sm text-mute">Nothing in this group.</p>}
        </section>
      ))}
    </div>
  );
}

export function HistoryView({ projectId, onOpen }: { projectId: string; onOpen: (id: string) => Promise<void> }) {
  const [rows, setRows] = useState<{ id: string; startedAt: string; status: string; scores?: AuditReport['scores'] }[]>([]);
  useEffect(() => {
    if (!projectId) return;
    api.audits(projectId).then(setRows).catch(() => setRows([]));
  }, [projectId]);
  if (!projectId) return <Empty title="Choose a project" body="History is kept per site, next to the app." />;
  if (!rows.length) return <Empty title="No history yet" body="Finished audits stay on disk so you can compare the next run with this one." />;
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.id}>
          <button className="flex w-full items-center justify-between rounded-2xl border border-line bg-panel px-4 py-3 text-left" onClick={() => onOpen(row.id)}>
            <span>{new Date(row.startedAt).toLocaleString()} · {row.status}</span>
            <span className="text-sm text-mute">{row.scores ? `Overall ${row.scores.overall}` : 'No score'}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SettingsView({ encryptionNote, onNotice, onError }: { encryptionNote: string; onNotice: (s: string) => void; onError: (s: string) => void }) {
  const [settings, setSettings] = useState<any>(null);
  const [secrets, setSecrets] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sites, setSites] = useState<string[]>([]);
  useEffect(() => {
    api.settings().then(setSettings).catch((err) => onError(err.message));
    api.secrets().then(setSecrets).catch(() => undefined);
  }, [onError]);
  if (!settings) return <p className="text-mute">Loading settings…</p>;
  const save = async () => {
    try {
      const next = await api.saveSettings(settings);
      setSettings(next);
      onNotice('Settings saved. Restart Argus if you changed the API port.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save settings');
    }
  };
  const saveKey = async (name: string) => {
    try {
      await api.saveSecret(name, drafts[name] || '');
      setDrafts({ ...drafts, [name]: '' });
      setSecrets(await api.secrets());
      onNotice(drafts[name] ? 'Key stored with the Windows account. It is not written in plaintext.' : 'Key removed.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not store the key');
    }
  };
  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm text-mute">Key storage: {encryptionNote}</p>
      <section className="grid gap-4 rounded-2xl border border-line bg-panel p-4 md:grid-cols-2">
        <Field label="Crawl page cap"><input className={inputClass} type="number" value={settings.maxPages} onChange={(e) => setSettings({ ...settings, maxPages: Number(e.target.value) })} /></Field>
        <Field label="Delay between requests (ms)"><input className={inputClass} type="number" value={settings.delayMs} onChange={(e) => setSettings({ ...settings, delayMs: Number(e.target.value) })} /></Field>
        <Field label="Local API port"><input className={inputClass} type="number" value={settings.apiPort} onChange={(e) => setSettings({ ...settings, apiPort: Number(e.target.value) })} /></Field>
        <Field label="xAI model"><input className={inputClass} value={settings.xaiModel} onChange={(e) => setSettings({ ...settings, xaiModel: e.target.value })} /></Field>
        <Field label="Ollama URL"><input className={inputClass} value={settings.ollamaUrl} onChange={(e) => setSettings({ ...settings, ollamaUrl: e.target.value })} /></Field>
        <Field label="Ollama model"><input className={inputClass} value={settings.ollamaModel} onChange={(e) => setSettings({ ...settings, ollamaModel: e.target.value })} /></Field>
        <Field label="Outbox folder">
          <div className="flex gap-2">
            <input className={inputClass} placeholder="Defaults to an outbox folder next to Argus.exe" value={settings.outboxDir} onChange={(e) => setSettings({ ...settings, outboxDir: e.target.value })} />
            <button className="rounded-xl border border-line px-3" onClick={async () => { const picked = await window.argusDesktop?.pickFolder(); if (picked) setSettings({ ...settings, outboxDir: picked }); }}>Browse</button>
          </div>
        </Field>
        <div className="md:col-span-2 flex flex-wrap gap-2">
          <button className="rounded-xl bg-gold px-4 py-2 text-sm font-medium text-ink" onClick={save}>Save settings</button>
          <button className="rounded-xl border border-line px-4 py-2 text-sm" onClick={() => api.rotateToken().then((r) => { setSettings({ ...settings, apiToken: r.apiToken }); onNotice('API token rotated. Update your Grok bots.'); })}>Rotate API token</button>
          <button className="rounded-xl border border-line px-4 py-2 text-sm" onClick={() => api.ollama().then((r) => onNotice(r.ok ? `Ollama is up at ${r.url} (${r.model}).` : `Ollama did not answer at ${r.url}.`)).catch((err) => onError(err.message))}>Test Ollama</button>
        </div>
        <p className="md:col-span-2 text-xs text-mute">Local API token (send as Authorization: Bearer …): {settings.apiToken}</p>
      </section>
      <section className="space-y-3 rounded-2xl border border-line bg-panel p-4">
        <h3 className="font-display text-xl">Optional keys</h3>
        <p className="text-sm text-mute">Leave these blank. PageSpeed works without a key. Grok review and title drafts need either an xAI key or Ollama. Search Console uses your own free Google OAuth client, not a paid key.</p>
        {([
          ['psi', 'PageSpeed Insights key (optional, free)'],
          ['xai', 'xAI API key'],
          ['gscClientId', 'Google OAuth client id'],
          ['gscClientSecret', 'Google OAuth client secret'],
        ] as const).map(([name, label]) => (
          <Field key={name} label={`${label}${secrets[name] ? ' · saved' : ''}`}>
            <div className="flex gap-2">
              <input className={inputClass} type="password" placeholder={secrets[name] ? 'Saved. Enter a new value to replace it.' : 'Not set'} value={drafts[name] || ''} onChange={(e) => setDrafts({ ...drafts, [name]: e.target.value })} />
              <button className="rounded-xl border border-line px-3" onClick={() => saveKey(name)}>Save</button>
              {secrets[name] && <button className="rounded-xl border border-line px-3" onClick={() => { setDrafts({ ...drafts, [name]: '' }); api.saveSecret(name, '').then(() => api.secrets().then(setSecrets)); }}>Clear</button>}
            </div>
          </Field>
        ))}
        <div className="flex flex-wrap gap-2">
          <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => api.gscConnect().then((r) => { setSites(r.sites); onNotice('Search Console connected.'); }).catch((err) => onError(err.message))}>Connect Search Console</button>
          <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => api.gscSites().then((r) => setSites(r.sites)).catch((err) => onError(err.message))}>List properties</button>
        </div>
        {!!sites.length && <ul className="text-sm">{sites.map((site) => <li key={site}>{site}</li>)}</ul>}
      </section>
    </div>
  );
}

function blank(project: Project | null) {
  return {
    name: project?.name || '',
    url: project?.url || '',
    platform: (project?.platform || 'wordpress') as Platform,
    country: project?.country || '',
    gscProperty: project?.gscProperty || '',
    keywordsText: project?.targetKeywords.join(', ') || '',
    competitorsText: project?.competitors.join('\n') || '',
  };
}

function splitLines(value: string): string[] {
  return value.split(/\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
}
function splitComma(value: string): string[] {
  return value.split(/,/).map((s) => s.trim()).filter(Boolean).slice(0, 20);
}
function plainIssue(code: string): string {
  const text: Record<string, string> = {
    http_error: 'The server returned an error, or the request never completed. Firewall blocks are listed separately.',
    http_not_found: 'The URL returned a client error, usually 404.',
    redirect_loop: 'The redirect chain repeats a URL or runs past five hops.',
    redirect_chain: 'More than one redirect. A single trailing-slash or https hop is not included.',
    blocked_by_security: '403, 429, or a firewall page. Argus slowed down and retried once.',
    missing_alt: 'Only a small share of images on these pages lack alt text.',
    missing_alt_many: 'A large share of images on these pages lack alt text.',
    thin_content: 'Main text is under 300 words. The count excludes nav, footer, and sidebar.',
    missing_author: 'No author was found in schema, meta tags, a byline, or an author archive.',
    missing_about: 'No about page was crawled or linked.',
  };
  return text[code] || 'Measured from the crawl or from the free public sources named in the detail.';
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}
