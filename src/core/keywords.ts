import type { Suggestion } from '../shared/types';

export const QUESTION_PREFIXES = ['how', 'what', 'why', 'when', 'where', 'which', 'can', 'does', 'is', 'best'];
export const QUERY_SUFFIXES = ['meaning', 'free', 'today', 'yes or no'];

export function parseSuggest(body: string): string[] {
  try {
    const data = JSON.parse(body) as unknown;
    if (Array.isArray(data) && Array.isArray(data[1])) {
      return data[1].map((s) => String(s)).filter(Boolean);
    }
  } catch {
    return [];
  }
  return [];
}

export function suggestQueries(seed: string, alphabet: boolean): { q: string; kind: Suggestion['kind'] }[] {
  const base = seed.trim();
  const out: { q: string; kind: Suggestion['kind'] }[] = [{ q: base, kind: 'seed' }];
  for (const prefix of QUESTION_PREFIXES) out.push({ q: `${prefix} ${base}`, kind: 'question' });
  for (const suffix of QUERY_SUFFIXES) out.push({ q: `${base} ${suffix}`, kind: 'question' });
  if (alphabet) {
    for (let i = 0; i < 26; i++) out.push({ q: `${base} ${String.fromCharCode(97 + i)}`, kind: 'alphabet' });
  }
  return out;
}

export function classifySuggestion(text: string, kind: Suggestion['kind']): Suggestion['kind'] {
  if (/^(how|what|why|when|where|which|can|does|is|are|best)\b/i.test(text) || /\b(meaning|yes or no|free|today)\b/i.test(text) || text.includes('?')) return 'question';
  return kind;
}

export function parseWikiOpenSearch(body: string): string[] {
  try {
    const data = JSON.parse(body) as unknown;
    if (Array.isArray(data) && Array.isArray(data[1])) return data[1].map((item) => String(item)).filter(Boolean);
  } catch {
    return [];
  }
  return [];
}

export async function fetchSuggestions(
  query: string,
  source: 'google' | 'bing',
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string[]> {
  const url =
    source === 'google'
      ? `https://suggestqueries.google.com/complete/search?client=firefox&hl=en&q=${encodeURIComponent(query)}`
      : `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(query)}`;
  const res = await fetchImpl(url, { signal, headers: { accept: 'application/json' } });
  if (!res.ok) return [];
  return parseSuggest(await res.text());
}
