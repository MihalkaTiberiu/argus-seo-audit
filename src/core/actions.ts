import type { Action, Issue } from '../shared/types';
import { bucketFor, effortOf, howToFix, impactOf, type FixContext } from './fixes';

const BUCKET_ORDER = { quick: 0, week: 1, strategic: 2 };
const IMPACT_ORDER = { high: 0, medium: 1, low: 2 };

export function buildActions(issues: Issue[], ctx: FixContext): Action[] {
  return issues
    .filter((issue) => issue.severity !== 'info')
    .map((issue) => {
      const impact = impactOf(issue.code);
      const effort = effortOf(issue.code);
      return {
        id: issue.id,
        code: issue.code,
        category: issue.category,
        title: issue.title,
        impact,
        effort,
        bucket: bucketFor(impact, effort),
        affectedUrls: [...new Set(issue.urls)],
        affectedCount: [...new Set(issue.urls)].length,
        howToFix: howToFix(issue, ctx),
        evidence: issue.detail,
      };
    })
    .sort((a, b) => BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] || IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact] || b.affectedCount - a.affectedCount);
}
