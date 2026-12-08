import type { TrendsResult } from '../shared/types';

function stripXssi(text: string): string {
  return text.replace(/^\)\]\}',?\n?/, '');
}

export function parseTrendsExplore(body: string): { token: string; req: string } | null {
  try {
    const data = JSON.parse(stripXssi(body)) as { widgets?: { id?: string; token?: string; request?: unknown }[] };
    const widget = data.widgets?.find((w) => w.id === 'TIMESERIES' && w.token);
    if (!widget?.token || !widget.request) return null;
    return { token: widget.token, req: JSON.stringify(widget.request) };
  } catch {
    return null;
  }
}

export function seasonNote(points: { date: string; value: number }[]): string | null {
  const buckets = new Map<string, number[]>();
  for (const point of points) {
    const month = point.date.match(/[A-Za-z]{3,}/)?.[0];
    if (!month) continue;
    buckets.set(month, [...(buckets.get(month) || []), point.value]);
  }
  if (buckets.size < 6) return null;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const overall = mean(points.map((point) => point.value)) || 1;
  const peaks = [...buckets.entries()].filter(([, values]) => mean(values) > overall * 1.35).map(([month]) => month);
  if (!peaks.length) return null;
  return `Relative interest is higher in ${peaks.join(' and ')}. This is a Trends index, not a search volume.`;
}

export function parseTrendsSeries(body: string): { date: string; value: number }[] {
  try {
    const data = JSON.parse(stripXssi(body)) as {
      default?: { timelineData?: { formattedTime?: string; time?: string; value?: number[] }[] };
    };
    return (data.default?.timelineData ?? [])
      .map((row) => ({
        date: row.formattedTime || row.time || '',
        value: Array.isArray(row.value) ? Number(row.value[0]) : 0,
      }))
      .filter((row) => row.date);
  } catch {
    return [];
  }
}

export async function fetchTrends(
  keyword: string,
  geo: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<TrendsResult> {
  const empty: TrendsResult = { available: false, keyword, points: [], related: [], reason: 'Trends did not respond.' };
  try {
    const req = JSON.stringify({
      comparisonItem: [{ keyword, geo: geo || '', time: 'today 12-m' }],
      category: 0,
      property: '',
    });
    const explore = await fetchImpl(
      `https://trends.google.com/trends/api/explore?hl=en-US&tz=0&req=${encodeURIComponent(req)}`,
      { signal, headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } },
    );
    if (!explore.ok) return { ...empty, reason: `Google Trends returned ${explore.status}. This source often blocks automated reads.` };
    const widget = parseTrendsExplore(await explore.text());
    if (!widget) return { ...empty, reason: 'Google Trends did not return a time series Argus could read.' };
    const series = await fetchImpl(
      `https://trends.google.com/trends/api/widgetdata/multiline?hl=en-US&tz=0&req=${encodeURIComponent(widget.req)}&token=${encodeURIComponent(widget.token)}`,
      { signal, headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } },
    );
    if (!series.ok) return { ...empty, reason: `Google Trends series returned ${series.status}.` };
    const points = parseTrendsSeries(await series.text());
    if (!points.length) return { ...empty, reason: 'Google Trends returned an empty series.' };
    return { available: true, keyword, points, related: [] };
  } catch (err) {
    return { ...empty, reason: err instanceof Error ? err.message : 'Trends failed.' };
  }
}
