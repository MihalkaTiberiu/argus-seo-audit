const STOP = new Set(
  `a an the and or but if then else of to for in on at by from with as is are was were be been being it this that these those i you we they he she them our your their not no nor so too very just than into over after before about between out up down off than can will may should would could do does did doing have has had having what which who whom how why when where also more most other such only own same each few both any all per via using use used than its`.split(
    /\s+/,
  ),
);

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
}

export function ngrams(text: string): Map<string, number> {
  const words = tokens(text);
  const counts = new Map<string, number>();
  const add = (phrase: string) => counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
  for (const w of words) if (w.length > 4) add(w);
  for (let i = 0; i < words.length - 1; i++) add(`${words[i]} ${words[i + 1]}`);
  for (let i = 0; i < words.length - 2; i++) add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  return counts;
}

export function mergeCounts(maps: Map<string, number>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const map of maps) {
    for (const [k, v] of map) out.set(k, (out.get(k) ?? 0) + v);
  }
  return out;
}

export function topPhrases(map: Map<string, number>, limit = 30): { phrase: string; count: number }[] {
  return [...map.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([phrase, count]) => ({ phrase, count }));
}
