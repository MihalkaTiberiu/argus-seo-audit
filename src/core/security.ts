export function isSecurityResponse(status: number, body: string): boolean {
  if (status === 403 || status === 429) return true;
  const sample = body.slice(0, 8000);
  return /cf-browser-verification|cf-challenge|challenge-platform|attention required \| cloudflare|just a moment\.\.\.|wordfence|sucuri website firewall|akamai ghost|incapsula incident id/i.test(sample);
}

export const SECURITY_LABEL = "Blocked by the server's security (firewall/WAF may have rate-limited the crawler)";
