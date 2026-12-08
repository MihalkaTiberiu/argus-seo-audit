import type { AuditReport, CompareResult, Issue } from '../shared/types';

function keyOf(issue: Issue): string {
  return `${issue.code}|${[...issue.urls].sort().join(',')}`;
}

export function compareReports(previous: AuditReport, next: Pick<AuditReport, 'scores' | 'issues' | 'pages' | 'crawledAt'>): CompareResult {
  const prev = new Set(previous.issues.filter((i) => i.severity !== 'info').map(keyOf));
  const curr = new Set(next.issues.filter((i) => i.severity !== 'info').map(keyOf));
  const resolved = [...prev].filter((k) => !curr.has(k)).slice(0, 30);
  const appeared = [...curr].filter((k) => !prev.has(k)).slice(0, 30);
  return {
    previousAt: previous.crawledAt,
    technical: next.scores.technical - previous.scores.technical,
    aio: next.scores.aio - previous.scores.aio,
    overall: next.scores.overall - previous.scores.overall,
    resolved,
    appeared,
    pageCountDelta: next.pages.length - previous.pages.length,
  };
}
