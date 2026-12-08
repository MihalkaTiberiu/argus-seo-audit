import type { PsiResult } from '../shared/types';

interface PsiJson {
  lighthouseResult?: {
    categories?: { performance?: { score?: number } };
    audits?: Record<string, { numericValue?: number }>;
  };
  loadingExperience?: { metrics?: Record<string, { percentile?: number }> };
  error?: { message?: string };
}

function labMs(audits: Record<string, { numericValue?: number }> | undefined, key: string): number | null {
  const v = audits?.[key]?.numericValue;
  return typeof v === 'number' ? Math.round(v) : null;
}

export function parsePsi(body: string, url: string, keyless: boolean): PsiResult {
  let data: PsiJson;
  try {
    data = JSON.parse(body) as PsiJson;
  } catch {
    return { url, strategy: 'mobile', score: null, lcpMs: null, cls: null, inpMs: null, source: 'none', error: 'PageSpeed returned something that was not JSON.', keyless };
  }
  if (data.error?.message) {
    return { url, strategy: 'mobile', score: null, lcpMs: null, cls: null, inpMs: null, source: 'none', error: data.error.message, keyless };
  }
  const audits = data.lighthouseResult?.audits;
  const field = data.loadingExperience?.metrics;
  const fieldLcp = field?.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? field?.LCP?.percentile;
  const fieldCls = field?.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile;
  const fieldInp = field?.INTERACTION_TO_NEXT_PAINT?.percentile ?? field?.EXPERIMENTAL_INTERACTION_TO_NEXT_PAINT?.percentile;
  const hasField = fieldLcp != null || fieldInp != null;
  const clsLabRaw = audits?.['cumulative-layout-shift']?.numericValue;
  return {
    url,
    strategy: 'mobile',
    score: data.lighthouseResult?.categories?.performance?.score != null ? Math.round((data.lighthouseResult.categories.performance.score || 0) * 100) : null,
    lcpMs: fieldLcp ?? labMs(audits, 'largest-contentful-paint'),
    cls: fieldCls != null ? Math.round(fieldCls) / 100 : typeof clsLabRaw === 'number' ? Math.round(clsLabRaw * 1000) / 1000 : null,
    inpMs: fieldInp ?? labMs(audits, 'interaction-to-next-paint') ?? labMs(audits, 'experimental-interaction-to-next-paint'),
    source: hasField ? 'field' : audits ? 'lab' : 'none',
    keyless,
  };
}

export async function fetchPsi(url: string, apiKey: string | null | undefined, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<PsiResult> {
  const keyless = !apiKey;
  const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  endpoint.searchParams.set('url', url);
  endpoint.searchParams.set('strategy', 'mobile');
  endpoint.searchParams.set('category', 'performance');
  if (apiKey) endpoint.searchParams.set('key', apiKey);
  try {
    const res = await fetchImpl(endpoint.toString(), { signal });
    const body = await res.text();
    if (!res.ok) {
      const parsed = parsePsi(body, url, keyless);
      if (parsed.error) return parsed;
      return { ...parsed, error: `PageSpeed returned ${res.status}. A free key raises the anonymous rate limit.`, source: 'none', score: null };
    }
    return parsePsi(body, url, keyless);
  } catch (err) {
    return {
      url,
      strategy: 'mobile',
      score: null,
      lcpMs: null,
      cls: null,
      inpMs: null,
      source: 'none',
      keyless,
      error: err instanceof Error ? err.message : 'PageSpeed failed.',
    };
  }
}
