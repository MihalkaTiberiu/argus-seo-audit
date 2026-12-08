export function hostKey(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
}

export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
  if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/** Resolve a redirect target without collapsing a trailing slash. */
export function resolveHop(raw: string, base?: string): string | null {
  try {
    const u = new URL(raw.trim(), base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    u.hostname = u.hostname.toLowerCase();
    if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) u.port = '';
    return u.href;
  } catch {
    return null;
  }
}

/** A single hop that only adds or removes a slash, switches to https, or adds or drops www. */
export function isCanonicalHop(from: string, to: string): boolean {
  try {
    const a = new URL(from);
    const b = new URL(to);
    const path = (value: URL) => value.pathname.replace(/\/+$/, '') || '/';
    if (path(a) !== path(b) || a.search !== b.search) return false;
    return hostKey(a.hostname) === hostKey(b.hostname);
  } catch {
    return false;
  }
}

export function normalizeUrl(raw: string, base?: string): string | null {
  try {
    const u = new URL(raw.trim(), base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) {
      u.port = '';
    }
    u.hostname = u.hostname.toLowerCase();
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
    return u.href;
  } catch {
    return null;
  }
}

export function sameSite(a: string, b: string): boolean {
  try {
    return hostKey(new URL(a).hostname) === hostKey(new URL(b).hostname);
  } catch {
    return false;
  }
}

export function originOf(url: string): string {
  const u = new URL(url);
  return u.origin;
}

export function domainOf(url: string): string {
  try {
    return hostKey(new URL(url).hostname);
  } catch {
    return '';
  }
}

const SKIP_EXT = /\.(docx?|xlsx?|pptx?|pdf|zip|gz|rar|7z|csv|jpg|jpeg|png|gif|webp|svg|ico|mp4|mp3|wav|webm|m4a|mov|avi|css|js|mjs|woff2?|ttf|eot|xml|json|rss|atom)(\?|#|$)/i;

export function isFileUrl(url: string): boolean {
  try {
    return SKIP_EXT.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export function isHtmlContentType(contentType: string): boolean {
  const type = contentType.toLowerCase();
  return type.includes('text/html') || type.includes('application/xhtml+xml');
}

export function looksLikeHtmlPath(url: string): boolean {
  return !isFileUrl(url);
}

const SKIP_PATH = [
  /\/wp-json\b/i,
  /\/xmlrpc\.php/i,
  /\/wp-admin\b/i,
  /\/wp-login\.php/i,
  /\/feed\/?$/i,
  /\/comments\/feed/i,
  /\/cart\/?$/i,
  /\/checkout\b/i,
  /\/my-account\b/i,
  /[?&]replytocom=/i,
  /\/attachment\//i,
  /\/embed\/?$/i,
];

export function shouldSkipPath(url: string): boolean {
  return SKIP_PATH.some((re) => re.test(url));
}

export function hostAllowed(hostname: string, startHost: string): boolean {
  if (!isPrivateHost(hostname)) return true;
  return hostKey(hostname) === hostKey(startHost);
}

export function absUrl(href: string, base: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#') || /^(mailto:|tel:|javascript:|data:)/i.test(trimmed)) return null;
  return normalizeUrl(trimmed, base);
}
