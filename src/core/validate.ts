import type { SerpSnapshot, TopicGap } from '../shared/types';
import { isBrandPhrase, type brandTerms } from './queries';

export function validatedQuerySet(queries: string[]): Set<string> {
  return new Set(queries.map((query) => query.toLowerCase().replace(/\s+/g, ' ').trim()).filter(Boolean));
}

export function serpDominatedByOneDomain(snapshot: SerpSnapshot | undefined): boolean {
  if (!snapshot || snapshot.results.length < 5) return false;
  const counts = new Map<string, number>();
  for (const result of snapshot.results) counts.set(result.domain, (counts.get(result.domain) || 0) + 1);
  const top = Math.max(...counts.values());
  return top / snapshot.results.length >= 0.6;
}

export function filterValidatedTopics(
  topics: TopicGap[],
  allowed: Set<string>,
  brands: Set<string>,
  serps: SerpSnapshot[],
): TopicGap[] {
  return topics.filter((topic) => {
    const key = topic.phrase.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!allowed.has(key)) return false;
    if (isBrandPhrase(key, brands)) return false;
    const serp = serps.find((row) => row.keyword.toLowerCase() === key);
    if (serpDominatedByOneDomain(serp)) return false;
    return true;
  });
}

export type BrandSet = ReturnType<typeof brandTerms>;
