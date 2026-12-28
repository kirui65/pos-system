import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { resolve as resolvePath } from 'node:path';
import { Server } from 'http';
import { createApp } from '../src/app';

let server: Server;
let baseUrl: string;

before(async () => {
  // Use the source index so these tests can run before the dashboard build in CI.
  const app = createApp(resolvePath(__dirname, '../../dashboard'));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        baseUrl = `http://127.0.0.1:${address.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

test('Dashboard: browser visits and refreshes load the app on every tab', async () => {
  const headers = { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
  for (const path of ['/overview', '/sell', '/sales', '/inventory', '/shifts', '/reports', '/settings', '/sell/?from=login']) {
    const res = await fetch(baseUrl + path, { headers });
    assert.equal(res.status, 200, path);
    assert.ok(res.headers.get('content-type')?.startsWith('text/html'));
    assert.match(res.headers.get('vary') ?? '', /Accept/i);
    assert.match(await res.text(), /<div id="root">/);
  }
});

test('Dashboard: API requests on shared paths still require authentication', async () => {
  for (const path of ['/sales?limit=50', '/inventory', '/shifts', '/settings']) {
    for (const accept of ['*/*', 'application/json', 'application/json,text/html;q=0.5']) {
      const res = await fetch(baseUrl + path, { headers: { Accept: accept } });
      assert.equal(res.status, 401, path);
      assert.equal((await res.json()).error.code, 'UNAUTHORIZED');
    }
  }
  for (const [method, path] of [['GET', '/auth/me'], ['GET', '/shifts/current'], ['POST', '/sales']]) {
    const res = await fetch(baseUrl + path, { method, headers: { Accept: 'text/html' } });
    assert.equal(res.status, 401, path);
    assert.equal((await res.json()).error.code, 'UNAUTHORIZED');
  }
});

test('HTTP API: GET /health returns expected health payload and status', async () => {
  const res = await fetch(`${baseUrl}/health`);
  // If database is up -> 200, if down -> 503 with DATABASE_UNAVAILABLE
  assert.ok(res.status === 200 || res.status === 503);

  const body = (await res.json()) as any;
  if (res.status === 200) {
    assert.equal(body.status, 'ok');
  } else {
    assert.equal(body.error?.code, 'DATABASE_UNAVAILABLE');
  }
});

test('HTTP API: Helmet security headers are present on responses', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
});

test('HTTP API: Protected routes reject requests without Authorization token', async () => {
  const protectedEndpoints = ['/sales', '/shifts', '/products', '/customers', '/sync/pull'];

  for (const endpoint of protectedEndpoints) {
    const res = await fetch(`${baseUrl}${endpoint}`);
    assert.equal(res.status, 401, `Endpoint ${endpoint} should return 401 when unauthenticated`);
    const body = (await res.json()) as { error: { code: string; message: string } };
    assert.equal(body.error.code, 'UNAUTHORIZED');
  }
});

test('HTTP API: Protected routes reject requests with invalid bearer token', async () => {
  const res = await fetch(`${baseUrl}/sales`, {
    headers: {
      Authorization: 'Bearer invalid.token.value',
    },
  });
  assert.equal(res.status, 401);
  const body = (await res.json()) as { error: { code: string } };
  assert.equal(body.error.code, 'UNAUTHORIZED');
});
