import type { CrawledPage, FaqIdea, GapReport, Ideas, LinkIdea, Platform } from '../shared/types';
import { detectBrand, proposeTitle } from './title';
import { hostKey } from './url';

export function proposeMeta(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length < 40) return '';
  if (clean.length <= 155) return clean;
  const cut = clean.slice(0, 152).replace(/\s+\S*$/, '').trim();
  return cut.length >= 50 ? cut : clean.slice(0, 155).trim();
}

export function draftLlms(name: string, url: string, pages: CrawledPage[]): string {
  const lines = [`# ${name}`, '', `> ${pages[0]?.h1s[0] || pages[0]?.title || name}`, '', '## Key pages'];
  for (const page of pages.filter((p) => p.indexable && p.status === 200).slice(0, 12)) {
    const label = page.h1s[0] || page.title || page.url;
    const blurb = (page.answerPassages[0] || page.metaDescription || page.textSample).replace(/\s+/g, ' ').trim().slice(0, 140);
    lines.push(`- [${label}](${page.url}): ${blurb}`);
  }
  lines.push('', `## Contact`, `- Site: ${url}`);
  return lines.join('\n');
}

function jaccard(a: string, b: string): number {
  const as = new Set(a.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  const bs = new Set(b.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  if (!as.size || !bs.size) return 0;
  let inter = 0;
  for (const w of as) if (bs.has(w)) inter += 1;
  return inter / (as.size + bs.size - inter);
}

export function ruleIdeas(input: {
  name: string;
  url: string;
  platform: Platform;
  pages: CrawledPage[];
  gaps: GapReport;
}): Ideas {
  const brand = detectBrand(input.pages, input.name);
  const titles = input.pages
    .filter((p) => p.indexable && p.status === 200)
    .map((p) => {
      const proposed = proposeTitle(p, brand);
      return proposed ? { url: p.url, current: p.title, proposed, why: `The current title is about ${p.titleLength} characters and is wide enough to truncate. The suggestion keeps the brand spelling “${brand}”.` } : null;
    })
    .filter((row): row is NonNullable<typeof row> => !!row)
    .slice(0, 12);
  const metas = input.pages
    .filter((p) => p.indexable && p.status === 200 && !p.metaDescription)
    .slice(0, 12)
    .map((p) => ({
      url: p.url,
      current: '',
      proposed: proposeMeta(p.answerPassages[0] || p.textSample),
    }));
  const faqs: FaqIdea[] = [];
  for (const page of input.pages.filter((p) => p.questionHeadings.length)) {
    for (const question of page.questionHeadings.slice(0, 3)) {
      faqs.push({
        pageUrl: page.url,
        question,
        answerGuidance: 'Answer in the first sentence, using only facts already on the page. Then add two or three sentences of context. Do not invent studies, prices, or statistics.',
      });
    }
  }
  for (const q of input.gaps.questions.filter((q) => !q.covered).slice(0, 8)) {
    faqs.push({
      pageUrl: input.url,
      question: q.question,
      answerGuidance: `This question showed up in ${q.source} and no crawled heading covers it. Add a section that answers it in the first sentence, or a new page if it deserves one.`,
    });
  }
  const briefs = input.gaps.topics.slice(0, 6).map((topic) => ({
    topic: topic.phrase,
    why: `Competitors use this phrase on crawled pages (${topic.competitorCount} times) and your crawl does not. This is a topic gap, not a search volume.`,
    outline: [
      `Open with a one-sentence definition of ${topic.phrase}.`,
      'Answer the obvious follow-up questions as H2s.',
      'Add a short example from your own pages.',
      'Link to the closest page you already have.',
    ],
  }));
  const links: LinkIdea[] = [];
  const indexable = input.pages.filter((p) => p.indexable && p.status === 200);
  const orphans = indexable.filter((p) => p.inlinks === 0 && hostKey(new URL(p.url).hostname) === hostKey(new URL(input.url).hostname) && p.url !== input.pages[0]?.url);
  for (const orphan of orphans.slice(0, 6)) {
    let best = indexable[0];
    let bestScore = 0;
    for (const candidate of indexable) {
      if (candidate.url === orphan.url) continue;
      const score = jaccard(`${candidate.title} ${candidate.textSample}`, `${orphan.title} ${orphan.textSample}`);
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    links.push({
      from: best?.url || input.url,
      to: orphan.url,
      anchor: orphan.h1s[0] || orphan.title || 'related guide',
      why: 'Nothing in the crawl links to this page. Add a contextual link from the closest page, or from the homepage if nothing is close.',
    });
  }
  return {
    source: 'rules',
    titles,
    metas,
    faqs: faqs.slice(0, 16),
    briefs,
    internalLinks: links,
    llmsTxtDraft: draftLlms(input.name, input.url, input.pages),
    notes: ['These drafts are rule-based. They reuse words already on the page. They are not claims about demand.'],
  };
}

export function mergeAiIdeas(base: Ideas, source: 'ollama' | 'xai', raw: string): Ideas {
  const json = extractJson(raw);
  if (!json) {
    return { ...base, notes: [...base.notes, `${source} replied, but the reply was not JSON Argus could apply. The rule-based drafts are unchanged.`, raw.slice(0, 500)] };
  }
  const titles = Array.isArray(json.titles) ? json.titles : [];
  const metas = Array.isArray(json.metas) ? json.metas : [];
  const faqs = Array.isArray(json.faqs) ? json.faqs : [];
  const next = { ...base, source, notes: [...base.notes, `Titles, descriptions, and FAQ answers were redrafted by ${source === 'xai' ? 'Grok' : 'the local Ollama model'}. Check every fact before publishing.`] };
  for (const row of titles) {
    if (!row || typeof row.url !== 'string' || typeof row.proposed !== 'string') continue;
    const found = next.titles.find((t) => t.url === row.url);
    if (found && row.proposed.trim()) found.proposed = row.proposed.trim().slice(0, 70);
  }
  for (const row of metas) {
    if (!row || typeof row.url !== 'string' || typeof row.proposed !== 'string') continue;
    const found = next.metas.find((t) => t.url === row.url);
    if (found && row.proposed.trim()) found.proposed = row.proposed.trim().slice(0, 170);
  }
  const aiFaqs = faqs
    .filter((row) => row && typeof row.question === 'string' && typeof row.answer === 'string')
    .slice(0, 8)
    .map((row) => ({
      pageUrl: typeof row.pageUrl === 'string' ? row.pageUrl : base.faqs[0]?.pageUrl || '',
      question: String(row.question),
      answerGuidance: String(row.answer).slice(0, 600),
    }));
  if (aiFaqs.length) next.faqs = [...aiFaqs, ...base.faqs.filter((f) => !aiFaqs.some((a) => a.question === f.question))].slice(0, 16);
  return next;
}

function extractJson(raw: string): Record<string, unknown> | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const text = fenced ? fenced[1] : raw;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function aiPrompt(ideas: Ideas, pages: CrawledPage[]): { system: string; user: string } {
  const pack = pages.slice(0, 6).map((p) => ({
    url: p.url,
    title: p.title,
    h1: p.h1s[0] || '',
    text: p.textSample.slice(0, 500),
    questions: p.questionHeadings.slice(0, 4),
  }));
  return {
    system:
      'You help a site owner rewrite on-page SEO. Use only the supplied page text. Do not invent search volumes, statistics, prices, studies, or backlink counts. Keep each title under 60 characters and each meta description under 155 characters. Reply with JSON only.',
    user: JSON.stringify({
      instruction: 'Improve the drafts. Return {"titles":[{"url":"","proposed":""}],"metas":[{"url":"","proposed":""}],"faqs":[{"pageUrl":"","question":"","answer":""}]}',
      drafts: { titles: ideas.titles.slice(0, 8), metas: ideas.metas.slice(0, 8), faqs: ideas.faqs.slice(0, 6) },
      pages: pack,
    }),
  };
}
