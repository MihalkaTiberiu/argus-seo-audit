import type { CrawledPage, GapReport, KeywordReport } from '../shared/types';
import { tokens } from './ngrams';
import { brandTerms, contiguousPhrases, isBrandPhrase, looksLikeQuery, ownPhrases } from './queries';
import { isHierarchical, seriesGroups, coveredBySeries } from './structure';

function covered(question: string, pages: CrawledPage[]): boolean {
  const needles = tokens(question);
  if (!needles.length) return false;
  return pages.some((p) => {
    const hay = tokens(`${p.title} ${p.h1s.join(' ')} ${p.questionHeadings.join(' ')}`).join(' ');
    return needles.every((n) => hay.includes(n));
  });
}

export function buildGaps(site: CrawledPage[], competitors: CrawledPage[], keywords: KeywordReport): GapReport {
  const siteText = site.filter((p) => p.indexable).map((p) => `${p.h1s.join(' ')} ${p.textSample}`).join('\n');
  const siteMap = contiguousPhrases(siteText);
  const owned = ownPhrases(site.flatMap((p) => [p.title, ...p.h1s]));
  const compPages = competitors.filter((p) => p.status === 200);
  const brands = brandTerms(
    compPages.map((p) => {
      try {
        return new URL(p.url).hostname;
      } catch {
        return '';
      }
    }),
    compPages.map((p) => p.title),
  );
  const topics: GapReport['topics'] = [];
  const byPhrase = new Map<string, { count: number; url?: string }>();
  for (const page of compPages) {
    const counts = contiguousPhrases(`${page.headings.map((h) => h.text).join(' ')} ${page.textSample}`);
    for (const [phrase, count] of counts) {
      if (!looksLikeQuery(phrase) || isBrandPhrase(phrase, brands) || owned.has(phrase)) continue;
      const row = byPhrase.get(phrase) ?? { count: 0, url: page.url };
      row.count += count;
      byPhrase.set(phrase, row);
    }
  }
  for (const [phrase, row] of byPhrase) {
    const yours = siteMap.get(phrase) ?? 0;
    if (row.count >= 2 && yours === 0) topics.push({ phrase, competitorCount: row.count, yourCount: 0, exampleUrl: row.url });
  }
  topics.sort((a, b) => b.competitorCount - a.competitorCount);
  const topTopics = topics.slice(0, 30);

  const questions: GapReport['questions'] = [];
  const seenQ = new Set<string>();
  const pushQ = (q: string, source: string) => {
    const key = q.toLowerCase().trim();
    if (!key || seenQ.has(key)) return;
    seenQ.add(key);
    questions.push({ question: q.trim(), source, covered: covered(q, site) });
  };
  for (const s of keywords.suggestions) if (s.kind === 'question') pushQ(s.text, `${s.source} autocomplete`);
  for (const serp of keywords.serps) {
    for (const q of serp.paa) pushQ(q, `${serp.source} people-also-ask`);
    for (const q of serp.related) if (/\?|^(how|what|why|best)\b/i.test(q)) pushQ(q, `${serp.source} related`);
  }
  for (const page of compPages) for (const q of page.questionHeadings) pushQ(q, `competitor heading`);

  const cannibalization: GapReport['cannibalization'] = [];
  const series = seriesGroups(site.map((page) => page.url));
  for (const [, urls] of groupBy(site.filter((p) => p.indexable && p.h1s[0]), (p) => (p.h1s[0] || '').toLowerCase().trim())) {
    if (urls.length < 2) continue;
    if (coveredBySeries(urls.map((page) => page.url), series)) continue;
    const hierarchical = urls.some((left, index) => urls.slice(index + 1).some((right) => isHierarchical(left, right)));
    if (hierarchical) continue;
    cannibalization.push({ keyword: urls[0].h1s[0] || urls[0].title, urls: urls.map((page) => page.url) });
  }

  const merges = cannibalization.slice(0, 12).map((group) => {
    const pages = group.urls
      .map((url) => site.find((p) => p.url === url))
      .filter((p): p is CrawledPage => !!p);
    const ranked = [...pages].sort((a, b) => b.wordCount + b.inlinks * 40 - (a.wordCount + a.inlinks * 40));
    const keep = ranked[0]?.url || group.urls[0];
    const redirect = group.urls.find((u) => u !== keep) || group.urls[1];
    return {
      keep,
      redirect,
      why: `Review before applying. "${group.keyword}" is the same primary heading on sibling pages, and neither URL is a parent of the other. Do not redirect them until a person confirms the intent.`,
    };
  });

  const notes = [
    'Topic gaps compare words on the crawled pages. They are not search volumes.',
    competitors.length
      ? `Compared with ${new Set(competitors.map((p) => p.url)).size} competitor URLs.`
      : 'No competitor pages were crawled, so topic gaps only use your own duplicate titles and question ideas.',
  ];

  return { topics: topTopics, questions: questions.slice(0, 40), cannibalization: dedupeCannibal(cannibalization).slice(0, 15), merges, notes };
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (!k) continue;
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

function dedupeCannibal(rows: GapReport['cannibalization']): GapReport['cannibalization'] {
  const seen = new Set<string>();
  const out: GapReport['cannibalization'] = [];
  for (const row of rows) {
    const key = [...row.urls].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}
