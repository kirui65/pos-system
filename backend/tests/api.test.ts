import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Server } from 'http';
import { app } from '../src/app';

let server: Server;
let baseUrl: string;

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        baseUrl = `http://localhost:${address.port}`;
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
