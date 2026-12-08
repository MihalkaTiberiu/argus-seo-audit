import type { Project } from '../shared/types';
import { normalizeUrl } from '../core/url';

export function normalizeProjectUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return normalizeUrl(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
}

export function collectSeedsForSuggest(project: Project): string[] {
  const seeds = project.targetKeywords.map((k) => k.trim()).filter(Boolean);
  if (seeds.length) return seeds.slice(0, 3);
  try {
    const host = new URL(project.url).hostname.replace(/^www\./, '');
    const name = host.split('.')[0]?.replace(/-/g, ' ');
    return name ? [name] : [];
  } catch {
    return [];
  }
}
