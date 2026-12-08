import type { AuditReport } from '../shared/types';

function csvCell(value: string | number): string {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function reportToMarkdown(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`# Argus audit — ${report.site.name}`);
  lines.push('');
  lines.push(`Crawled ${report.crawledAt} · ${report.site.url}`);
  lines.push(`Platform: ${report.site.platform}${report.site.seoPlugin ? ` · ${report.site.seoPlugin}` : ''}${report.site.wordpress ? ' · WordPress detected' : ''}`);
  lines.push('');
  lines.push('## Scores');
  lines.push('');
  lines.push(`| | Score |`);
  lines.push(`| --- | --- |`);
  lines.push(`| Technical | ${report.scores.technical} |`);
  lines.push(`| AI-search readiness | ${report.scores.aio} |`);
  lines.push(`| Overall | ${report.scores.overall} |`);
  lines.push('');
  if (report.compare) {
    const c = report.compare;
    lines.push(`Compared with ${c.previousAt}: technical ${signed(c.technical)}, AI-search ${signed(c.aio)}, overall ${signed(c.overall)}.`);
    lines.push('');
  }
  lines.push('## How to read this');
  lines.push('');
  for (const note of report.notes) lines.push(`- ${note}`);
  lines.push('');
  for (const bucket of ['quick', 'week', 'strategic'] as const) {
    const label = bucket === 'quick' ? 'Quick wins' : bucket === 'week' ? 'This week' : 'Strategic';
    const actions = report.actions.filter((a) => a.bucket === bucket);
    lines.push(`## ${label}`);
    lines.push('');
    if (!actions.length) {
      lines.push('None in this group.');
      lines.push('');
      continue;
    }
    for (const action of actions) {
      lines.push(`### ${action.title}`);
      lines.push('');
      lines.push(`Impact: ${action.impact} · Effort: ${action.effort} · Affects ${action.affectedCount}`);
      lines.push('');
      lines.push(action.howToFix);
      lines.push('');
    }
  }
  lines.push('## AI-search readiness');
  lines.push('');
  lines.push(`llms.txt: ${report.aio.llmsTxt.quality} (${report.aio.llmsTxt.url})`);
  lines.push('');
  for (const signal of report.aio.siteSignals) lines.push(`- ${signal.ok ? 'Yes' : 'No'} — ${signal.key}: ${signal.note}`);
  lines.push('');
  lines.push('| Bot | Status | Note |');
  lines.push('| --- | --- | --- |');
  for (const bot of report.aio.aiCrawlers) lines.push(`| ${bot.bot} | ${bot.status} | ${bot.detail} |`);
  lines.push('');
  lines.push('## Keywords');
  lines.push('');
  lines.push('Suggestions come from Google and Bing autocomplete. Difficulty is an estimate from public result pages. There are no search volumes.');
  lines.push('');
  if (report.keywords.difficulty.length) {
    lines.push('| Keyword | Estimate | Band | You appear | Why |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const row of report.keywords.difficulty) {
      lines.push(`| ${row.keyword} | ${row.score ?? '—'} | ${row.band} | ${row.youAppear ? 'yes' : 'no'} | ${row.reasons[0] || ''} |`);
    }
    lines.push('');
  } else lines.push('No result pages were read for difficulty.');
  if (report.keywords.trends.available) {
    lines.push(`Google Trends interest for “${report.keywords.trends.keyword}” returned ${report.keywords.trends.points.length} points. Values are relative interest, not volume.`);
    lines.push('');
  } else if (report.keywords.trends.reason) {
    lines.push(`Google Trends: ${report.keywords.trends.reason}`);
    lines.push('');
  }
  lines.push('## Content gaps');
  lines.push('');
  if (report.gaps.topics.length) {
    lines.push('| Phrase on competitors | Their count | Your count |');
    lines.push('| --- | --- | --- |');
    for (const topic of report.gaps.topics.slice(0, 20)) lines.push(`| ${topic.phrase} | ${topic.competitorCount} | ${topic.yourCount} |`);
    lines.push('');
  }
  const uncovered = report.gaps.questions.filter((q) => !q.covered);
  if (uncovered.length) {
    lines.push('Questions not covered by a heading on your site:');
    lines.push('');
    for (const q of uncovered.slice(0, 15)) lines.push(`- ${q.question} (${q.source})`);
    lines.push('');
  }
  if (report.gaps.merges.length) {
    lines.push('Merge candidates:');
    lines.push('');
    for (const merge of report.gaps.merges) lines.push(`- Review ${merge.keep} beside ${merge.redirect}. ${merge.why}`);
    lines.push('');
  }
  lines.push('## Backlinks (partial)');
  lines.push('');
  for (const note of report.backlinks.notes) lines.push(`- ${note}`);
  lines.push('');
  lines.push(`Common Crawl index: ${report.backlinks.commonCrawl.index || 'unavailable'} · captured URLs in sample: ${report.backlinks.commonCrawl.capturedUrls}`);
  if (report.backlinks.commonCrawl.error) lines.push(`Common Crawl note: ${report.backlinks.commonCrawl.error}`);
  lines.push('');
  if (report.backlinks.referringDomains.length) {
    lines.push('| Domain | Anchor | Rel | Checked | Example |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const row of report.backlinks.referringDomains) lines.push(`| ${row.domain} | ${row.anchor || ''} | ${row.rel || ''} | ${row.checkedAt || ''} | ${row.exampleUrl} |`);
    lines.push('');
  } else lines.push('No referring page was fetched with an actual link to this site.');
  lines.push('');
  if (report.backlinks.brandMentions?.length) {
    lines.push('Brand mentions without a link (outreach). These pages mention the site and are not competitor results:');
    lines.push('');
    for (const row of report.backlinks.brandMentions) lines.push(`- ${row.domain}: ${row.url} (checked ${row.checkedAt})`);
    lines.push('');
  }
  if (report.linkedFiles?.length) {
    lines.push('## Linked files');
    lines.push('');
    lines.push('These URLs were not audited as pages. They are files or non-HTML responses.');
    lines.push('');
    for (const file of report.linkedFiles) lines.push(`- ${file.url} (${file.contentType || 'file'})`);
    lines.push('');
  }
  lines.push('');
  lines.push('## Performance');
  lines.push('');
  if (!report.performance.length) lines.push('PageSpeed was not run.');
  for (const psi of report.performance) {
    if (psi.error) lines.push(`- ${psi.url}: ${psi.error}`);
    else lines.push(`- ${psi.url}: performance ${psi.score ?? '—'} (${psi.source}${psi.keyless ? ', no API key' : ''}). LCP ${psi.lcpMs ?? '—'} ms, CLS ${psi.cls ?? '—'}, INP ${psi.inpMs ?? '—'} ms.`);
  }
  lines.push('');
  lines.push('## Search Console');
  lines.push('');
  if (!report.gsc) lines.push('Search Console is not connected. Connect it in Settings for real clicks, impressions, and striking-distance queries.');
  else if (report.gsc.error) lines.push(report.gsc.error);
  else {
    lines.push(`${report.gsc.property} · ${report.gsc.startDate} to ${report.gsc.endDate}`);
    lines.push('');
    lines.push(`Striking distance (positions 8–20): ${report.gsc.striking.length}`);
    for (const row of report.gsc.striking.slice(0, 15)) lines.push(`- “${row.query}” position ${row.position.toFixed(1)}, ${row.impressions} impressions, ${row.clicks} clicks — ${row.page}`);
  }
  lines.push('');
  lines.push('## Pages');
  lines.push('');
  lines.push('| URL | Status | Words | Depth | Technical | AI-search |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const page of report.pages.slice(0, 200)) {
    lines.push(`| ${page.url} | ${page.status} | ${page.wordCount} | ${page.depth ?? '—'} | ${page.technicalScore} | ${page.aioScore} |`);
  }
  lines.push('');
  return lines.join('\n');
}

export function grokBrief(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`# Argus brief — ${report.site.host}`);
  lines.push('');
  lines.push('Do these in order. Use the URLs given. Do not invent search volumes, traffic, or backlink counts. Difficulty figures are estimates from public result pages. Free backlink data is partial.');
  lines.push('');
  lines.push(`Site: ${report.site.url}`);
  lines.push(`Platform: ${report.site.platform}${report.site.seoPlugin ? ` (${report.site.seoPlugin})` : ''}`);
  lines.push(`Scores: technical ${report.scores.technical}, AI-search ${report.scores.aio}, overall ${report.scores.overall}.`);
  lines.push('');
  const actions = report.actions.slice(0, 20);
  if (!actions.length) {
    lines.push('No actions were produced. Re-run the audit after the site responds.');
    return lines.join('\n');
  }
  actions.forEach((action, index) => {
    lines.push(`## ${index + 1}. ${imperative(action.title)}`);
    lines.push('');
    lines.push(`Impact ${action.impact}, effort ${action.effort}. Affects ${action.affectedCount}.`);
    lines.push('');
    lines.push(action.howToFix);
    lines.push('');
  });
  return lines.join('\n');
}

function imperative(title: string): string {
  const t = title.trim();
  if (/^(add|fix|rewrite|publish|remove|shorten|expand|merge|redirect|compress|connect|create|set|turn|update)/i.test(t)) return t;
  return `Fix: ${t}`;
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

export function issuesCsv(report: AuditReport): string {
  const lines = ['code,severity,title,url,detail'];
  for (const issue of report.issues) {
    const urls = issue.urls.length ? issue.urls : [''];
    for (const url of urls) lines.push([issue.code, issue.severity, issue.title, url, issue.detail].map(csvCell).join(','));
  }
  return lines.join('\n');
}

export function pagesCsv(report: AuditReport): string {
  const lines = ['url,status,title,words,depth,indexable,technical,aio,inlinks'];
  for (const page of report.pages) {
    lines.push([page.url, page.status, page.title, page.wordCount, page.depth ?? '', page.indexable ? 'yes' : 'no', page.technicalScore, page.aioScore, page.inlinks].map(csvCell).join(','));
  }
  return lines.join('\n');
}
