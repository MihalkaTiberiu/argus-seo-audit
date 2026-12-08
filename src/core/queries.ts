const STOP = new Set(
  `a an the and or but if then else of to for in on at by from with as is are was were be been being it this that these those i you we they he she them our your their not no nor so too very just than into over after before about between out up down off can will may should would could do does did doing have has had having what which who whom how why when where also more most other such only own same each few both any all per via using use used its`.split(/\s+/),
);

const GENERIC = new Set(['card', 'cards', 'free', 'online', 'daily', 'reading', 'readings', 'meaning', 'meanings', 'guide', 'home', 'page', 'blog', 'site', 'official']);

export function contiguousPhrases(text: string): Map<string, number> {
  const raw = text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const counts = new Map<string, number>();
  const content = (word: string) => word.length > 2 && !STOP.has(word) && !/^\d+$/.test(word);
  for (let size = 2; size <= 4; size++) {
    for (let i = 0; i <= raw.length - size; i++) {
      const gram = raw.slice(i, i + size);
      if (gram.some((word) => !content(word))) continue;
      const phrase = gram.join(' ');
      counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
    }
  }
  return counts;
}

export function looksLikeQuery(phrase: string): boolean {
  const words = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 6) return false;
  if (phrase.length > 60) return false;
  if (words.some((word) => word.length < 3 || /^\d+$/.test(word))) return false;
  return true;
}

export function brandTerms(domains: string[], names: string[]): Set<string> {
  const out = new Set<string>();
  for (const domain of domains) {
    const host = domain.replace(/^www\./, '').split('.')[0] || '';
    const phrase = host.split(/[-_]/).filter((word) => word.length > 2).join(' ');
    if (phrase.includes(' ')) out.add(phrase);
    else if (phrase.length >= 5 && !GENERIC.has(phrase)) out.add(phrase);
  }
  for (const name of names) {
    const piece = (name.split(/\s*[|–—:]/)[0] || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const words = piece.split(' ').filter((word) => word.length > 2 && !GENERIC.has(word) && !STOP.has(word));
    if (words.length >= 2 && words.length <= 4) out.add(words.join(' '));
  }
  return out;
}

export function isBrandPhrase(phrase: string, brands: Set<string>): boolean {
  const text = phrase.toLowerCase().trim();
  for (const brand of brands) {
    if (brand.includes(' ')) {
      if (text === brand || text.includes(brand)) return true;
    } else if (text === brand || text.startsWith(`${brand} `)) return true;
  }
  return false;
}

/** Turn titles and H1s into short queries. The full title is never returned as a query. */
export function queriesFromHeadings(headings: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (phrase: string) => {
    const key = phrase.toLowerCase();
    if (seen.has(key) || !looksLikeQuery(phrase)) return;
    seen.add(key);
    out.push(phrase);
  };
  for (const heading of headings) {
    const original = heading.replace(/\s+/g, ' ').trim();
    if (!original) continue;
    const pieces = original.split(/\s*[|–—]\s*|\s*:\s*/);
    const source = pieces.length > 1 ? pieces : [];
    for (const piece of source) {
      const words = piece
        .toLowerCase()
        .replace(/[^a-z0-9'\s-]/g, ' ')
        .replace(/-/g, ' ')
        .split(/\s+/)
        .filter((word) => word.length > 2 && !STOP.has(word));
      if (words.length >= 2 && words.length <= 6) push(words.join(' '));
    }
    if (!original.includes(':') && original.length <= 50) {
      const words = original
        .toLowerCase()
        .replace(/[^a-z0-9'\s-]/g, ' ')
        .replace(/-/g, ' ')
        .split(/\s+/)
        .filter((word) => word.length > 2 && !STOP.has(word));
      if (words.length >= 2 && words.length <= 5) push(words.join(' '));
    }
  }
  return out;
}

export function ownPhrases(titles: string[]): Set<string> {
  return new Set(titles.map((title) => title.toLowerCase().replace(/\s+/g, ' ').trim()).filter(Boolean));
}
