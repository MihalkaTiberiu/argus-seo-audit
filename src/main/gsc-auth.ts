import http from 'node:http';
import { emptyGsc, gscDateRange, parseGscRows, strikingDistance } from '../core/gsc';
import type { GscReport } from '../shared/types';
import type { SecretBox } from './secrets';

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

export async function connectGsc(secrets: SecretBox, openExternal: (url: string) => void): Promise<{ sites: string[] }> {
  const clientId = secrets.get('gscClientId');
  const clientSecret = secrets.get('gscClientSecret');
  if (!clientId || !clientSecret) throw new Error('Save a Google OAuth client id and secret first. Use a Desktop app client. It is free.');
  const { code, redirectUri } = await waitForCode(clientId, openExternal);
  const token = await exchange(clientId, clientSecret, code, redirectUri);
  if (!token.refresh_token) throw new Error('Google did not return a refresh token. Remove Argus from the Google account’s third-party access and try again.');
  secrets.set('gscRefresh', token.refresh_token);
  if (!token.access_token) throw new Error('Google did not return an access token.');
  return { sites: await listSites(token.access_token) };
}

export async function gscSites(secrets: SecretBox): Promise<string[]> {
  const access = await accessToken(secrets);
  return listSites(access);
}

export async function gscReport(secrets: SecretBox, property: string): Promise<GscReport> {
  if (!property) return emptyGsc('', 'Choose a Search Console property on the project.');
  try {
    const access = await accessToken(secrets);
    const range = gscDateRange();
    const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...range, dimensions: ['query', 'page'], rowLimit: 200 }),
    });
    const body = await res.json();
    if (!res.ok) {
      const message = (body as { error?: { message?: string } }).error?.message || `Search Console returned ${res.status}.`;
      return emptyGsc(property, message);
    }
    const rows = parseGscRows(body);
    return { property, ...range, rows, striking: strikingDistance(rows) };
  } catch (err) {
    return emptyGsc(property, err instanceof Error ? err.message : 'Search Console failed.');
  }
}

async function accessToken(secrets: SecretBox): Promise<string> {
  const refresh = secrets.get('gscRefresh');
  const clientId = secrets.get('gscClientId');
  const clientSecret = secrets.get('gscClientSecret');
  if (!refresh || !clientId || !clientSecret) throw new Error('Search Console is not connected.');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, client_secret: clientSecret }),
  });
  const data = (await res.json()) as { access_token?: string; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(data.error_description || 'Could not refresh the Search Console token.');
  return data.access_token;
}

async function listSites(access: string): Promise<string[]> {
  const res = await fetch('https://www.googleapis.com/webmasters/v3/sites', { headers: { authorization: `Bearer ${access}` } });
  const data = (await res.json()) as { siteEntry?: { siteUrl: string }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(data.error?.message || `Search Console returned ${res.status}.`);
  return (data.siteEntry ?? []).map((s) => s.siteUrl);
}

function waitForCode(clientId: string, openExternal: (url: string) => void): Promise<{ code: string; redirectUri: string }> {
  return new Promise((resolve, reject) => {
    let redirectUri = '';
    let settled = false;
    const finish = (err: Error | null, value?: { code: string; redirectUri: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.close();
      if (err) reject(err);
      else if (value) resolve(value);
    };
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404);
        res.end();
        return;
      }
      const code = url.searchParams.get('code');
      const err = url.searchParams.get('error');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Argus</title><body style="font-family:Segoe UI;background:#14160f;color:#f4f0e4;padding:48px"><h1>Argus</h1><p>Search Console is connected. You can close this tab.</p></body>');
      if (err || !code) finish(new Error(err || 'Google did not return a code.'));
      else finish(null, { code, redirectUri });
    });
    const timer = setTimeout(() => finish(new Error('Timed out waiting for Google. The browser window may have been closed.')), 180000);
    timer.unref?.();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      redirectUri = `http://127.0.0.1:${port}/callback`;
      const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      auth.searchParams.set('client_id', clientId);
      auth.searchParams.set('redirect_uri', redirectUri);
      auth.searchParams.set('response_type', 'code');
      auth.searchParams.set('scope', SCOPE);
      auth.searchParams.set('access_type', 'offline');
      auth.searchParams.set('prompt', 'consent');
      openExternal(auth.toString());
    });
  });
}

async function exchange(clientId: string, clientSecret: string, code: string, redirectUri: string): Promise<{ access_token?: string; refresh_token?: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const data = (await res.json()) as { access_token?: string; refresh_token?: string; error_description?: string };
  if (!res.ok) throw new Error(data.error_description || 'Google rejected the authorization code.');
  return data;
}
