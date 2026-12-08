import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../src/main/api';
import { appPaths } from '../src/main/paths';
import { Runner } from '../src/main/runner';
import { memorySecrets } from '../src/main/secrets';
import { Store } from '../src/main/store';

describe('local API', () => {
  let server: http.Server;
  let port = 0;
  let token = '';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-api-'));

  beforeAll(async () => {
    const paths = appPaths(dir);
    const store = new Store(paths.data);
    token = store.settings().apiToken;
    const secrets = memorySecrets();
    server = createServer({
      store,
      secrets,
      runner: new Runner(store, secrets),
      paths,
      rendererDir: dir,
      openExternal: () => undefined,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('requires the bearer token and refuses cross-site writes', async () => {
    const health = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    expect(health.status).toBe(401);
    const ok = await fetch(`http://127.0.0.1:${port}/api/v1/health`, { headers: { authorization: `Bearer ${token}` } });
    expect(ok.status).toBe(200);
    const cross = await fetch(`http://127.0.0.1:${port}/api/v1/audit`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'sec-fetch-site': 'cross-site',
      },
      body: '{}',
    });
    expect(cross.status).toBe(403);
    const secrets = await fetch(`http://127.0.0.1:${port}/api/v1/secrets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'xai', value: 'secret-value' }),
    });
    expect(secrets.status).toBe(200);
    const listed = await fetch(`http://127.0.0.1:${port}/api/v1/secrets`, { headers: { authorization: `Bearer ${token}` } });
    const body = await listed.json();
    expect(body.xai).toBe(true);
    expect(JSON.stringify(body)).not.toContain('secret-value');
  });
});
