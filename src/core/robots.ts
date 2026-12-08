export interface RobotRule {
  allow: boolean;
  path: string;
}

export interface RobotGroup {
  agents: string[];
  rules: RobotRule[];
  crawlDelaySec: number | null;
}

export interface RobotsRules {
  groups: RobotGroup[];
  sitemaps: string[];
  found: boolean;
}

export const AI_BOTS = [
  'GPTBot',
  'ChatGPT-User',
  'OAI-SearchBot',
  'Google-Extended',
  'PerplexityBot',
  'ClaudeBot',
  'anthropic-ai',
  'CCBot',
  'Applebot-Extended',
  'Bytespider',
  'Amazonbot',
  'meta-externalagent',
  'cohere-ai',
];

export function parseRobots(text: string): RobotsRules {
  const groups: RobotGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotGroup | null = null;
  let sawRule = false;

  const startGroup = () => {
    current = { agents: [], rules: [], crawlDelaySec: null };
    groups.push(current);
    sawRule = false;
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === 'user-agent') {
      if (!current || sawRule) startGroup();
      current!.agents.push(value);
    } else if (field === 'allow' || field === 'disallow') {
      if (!current) startGroup();
      sawRule = true;
      current!.rules.push({ allow: field === 'allow', path: value });
    } else if (field === 'crawl-delay') {
      if (!current) startGroup();
      const n = Number(value);
      if (Number.isFinite(n)) current!.crawlDelaySec = n;
    } else if (field === 'sitemap' && value) {
      sitemaps.push(value);
    }
  }
  return { groups, sitemaps, found: true };
}

function agentMatches(groupAgent: string, ua: string): boolean {
  const g = groupAgent.toLowerCase();
  const token = ua.split(/[\s/]/)[0]?.toLowerCase() ?? ua.toLowerCase();
  if (g === '*') return false;
  return token === g || ua.toLowerCase().includes(g);
}

function pickGroup(rules: RobotsRules, ua: string): RobotGroup | null {
  let best: RobotGroup | null = null;
  let bestLen = -1;
  for (const group of rules.groups) {
    for (const agent of group.agents) {
      if (agentMatches(agent, ua) && agent.length > bestLen) {
        best = group;
        bestLen = agent.length;
      }
    }
  }
  if (best) return best;
  return rules.groups.find((g) => g.agents.some((a) => a.trim() === '*')) ?? null;
}

function ruleMatches(pattern: string, path: string): boolean {
  if (pattern === '') return false;
  let re = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*') re += '.*';
    else if (ch === '$' && i === pattern.length - 1) re += '$';
    else re += ch.replace(/[.+?^{}()|[\]\\]/g, '\\$&');
  }
  if (!pattern.endsWith('$')) re += '.*';
  try {
    return new RegExp(re).test(path);
  } catch {
    return path.startsWith(pattern);
  }
}

export function isAllowed(rules: RobotsRules | null, ua: string, url: string): boolean {
  if (!rules) return true;
  const group = pickGroup(rules, ua);
  if (!group) return true;
  let path = '/';
  try {
    const u = new URL(url);
    path = u.pathname + u.search;
  } catch {
    return true;
  }
  let winner: RobotRule | null = null;
  for (const rule of group.rules) {
    if (!rule.path) continue;
    if (!ruleMatches(rule.path, path)) continue;
    if (!winner || rule.path.length > winner.path.length) winner = rule;
    else if (rule.path.length === winner.path.length && rule.allow && !winner.allow) winner = rule;
  }
  if (!winner) return true;
  return winner.allow;
}

export function crawlDelayMs(rules: RobotsRules | null, ua: string): number | null {
  if (!rules) return null;
  const group = pickGroup(rules, ua);
  if (!group?.crawlDelaySec) return null;
  return Math.min(15000, Math.max(0, group.crawlDelaySec * 1000));
}

export interface BotAccess {
  bot: string;
  status: 'allowed' | 'blocked' | 'inherits';
  detail: string;
}

export function aiBotAccess(rules: RobotsRules | null, sampleUrl: string): BotAccess[] {
  return AI_BOTS.map((bot) => {
    if (!rules) return { bot, status: 'inherits' as const, detail: 'No robots.txt. Crawlers are allowed by default.' };
    const specific = rules.groups.some((g) => g.agents.some((a) => a.toLowerCase() === bot.toLowerCase()));
    const allowed = isAllowed(rules, bot, sampleUrl);
    if (!specific) {
      return {
        bot,
        status: 'inherits' as const,
        detail: allowed
          ? 'No rule for this bot. It inherits the * group, which allows the homepage.'
          : 'No rule for this bot. It inherits the * group, which blocks the homepage.',
      };
    }
    return {
      bot,
      status: allowed ? ('allowed' as const) : ('blocked' as const),
      detail: allowed ? 'A specific rule allows the homepage.' : 'A specific rule blocks the homepage.',
    };
  });
}
