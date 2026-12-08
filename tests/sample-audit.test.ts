import { describe, expect, it } from 'vitest';
import { runAudit } from '../src/core/audit';
import { reportToMarkdown } from '../src/core/export';

async function online(): Promise<boolean> {
  try {
    const res = await fetch('https://example.com', { signal: AbortSignal.timeout(8000) });
    return res.ok;
  } catch {
    return false;
  }
}

const reachable = await online();

describe('sample public audit', () => {
  it.skipIf(!reachable)('audits example.com when the network is up', async () => {
    const report = await runAudit(
      {
        id: 'aud_example',
        projectId: 'prj_example',
        name: 'Example',
        url: 'https://example.com',
        platform: 'other',
        competitors: [],
        targetKeywords: [],
        country: 'US',
        maxPages: 3,
        delayMs: 200,
        competitorPages: 1,
        userAgent: 'ArgusBot/1.0 (personal SEO audit; respects robots.txt)',
        enrich: false,
      },
    );
    expect(report.pages.length).toBeGreaterThan(0);
    expect(report.pages[0].status).toBeGreaterThan(0);
    expect(report.scores.overall).toBeGreaterThanOrEqual(0);
    const markdown = reportToMarkdown(report);
    expect(markdown).toContain('example.com');
    expect(markdown).toContain('## Scores');
  });
});
