import { describe, expect, it } from 'vitest';
import { aiBotAccess, isAllowed, parseRobots } from '../src/core/robots';

const TEXT = `
User-agent: *
Disallow: /private
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php

User-agent: GPTBot
Disallow: /

User-agent: PerplexityBot
Allow: /

Sitemap: https://example.com/sitemap.xml
`;

describe('robots', () => {
  const rules = parseRobots(TEXT);

  it('blocks a private path and allows the rest', () => {
    expect(isAllowed(rules, 'ArgusBot/1.0', 'https://example.com/private/page')).toBe(false);
    expect(isAllowed(rules, 'ArgusBot/1.0', 'https://example.com/guides/fool')).toBe(true);
    expect(isAllowed(rules, 'ArgusBot/1.0', 'https://example.com/wp-admin/edit.php')).toBe(false);
    expect(isAllowed(rules, 'ArgusBot/1.0', 'https://example.com/wp-admin/admin-ajax.php')).toBe(true);
  });

  it('reads the sitemap and AI bot groups', () => {
    expect(rules.sitemaps).toEqual(['https://example.com/sitemap.xml']);
    const bots = aiBotAccess(rules, 'https://example.com/');
    expect(bots.find((b) => b.bot === 'GPTBot')?.status).toBe('blocked');
    expect(bots.find((b) => b.bot === 'PerplexityBot')?.status).toBe('allowed');
    expect(bots.find((b) => b.bot === 'ClaudeBot')?.status).toBe('inherits');
  });
});
