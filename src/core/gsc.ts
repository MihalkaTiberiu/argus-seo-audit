import type { GscReport, GscRow } from '../shared/types';

export function gscDateRange(now = new Date()): { startDate: string; endDate: string } {
  const end = new Date(now);
  end.setUTCDate(end.getUTCDate() - 3);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 28);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { startDate: fmt(start), endDate: fmt(end) };
}

export function lowCtr(rows: GscRow[]): GscRow[] {
  return rows.filter((row) => row.impressions >= 50 && row.ctr < 0.03 && row.position <= 15).sort((a, b) => b.impressions - a.impressions);
}

export function strikingDistance(rows: GscRow[]): GscRow[] {
  return rows
    .filter((row) => row.position >= 8 && row.position <= 20 && row.impressions > 0)
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position);
}

export function parseGscRows(body: unknown): GscRow[] {
  const data = body as { rows?: { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }[] };
  return (data.rows ?? []).map((row) => ({
    query: row.keys?.[0] || '',
    page: row.keys?.[1] || '',
    clicks: row.clicks ?? 0,
    impressions: row.impressions ?? 0,
    ctr: row.ctr ?? 0,
    position: row.position ?? 0,
  })).filter((row) => row.query);
}

export function emptyGsc(property: string, error: string): GscReport {
  const range = gscDateRange();
  return { property, ...range, rows: [], striking: [], error };
}
