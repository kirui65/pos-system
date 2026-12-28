import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Server } from 'http';
import { app } from '../src/app';
import { env } from '../src/config/env';
import { createToken } from '../src/utils/tokens';
import { pool } from '../src/db/pool';
import { AuthFixtures, createAuthFixtures, removeAuthFixtures } from './helpers/auth-fixtures';

let server: Server;
let baseUrl: string;
let fixtures: AuthFixtures | null = null;

function makeAccessToken(role: string) {
  const userId = fixtures?.userIds[role] ?? randomUUID();
  return createToken(
    {
      userId,
      businessId: fixtures?.businessId ?? randomUUID(),
      shopId: fixtures?.firstShopId ?? randomUUID(),
      role,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    300,
  );
}

before(async () => {
  let databaseReady = false;
  try {
    await pool.query('SELECT 1 FROM businesses LIMIT 1');
    databaseReady = true;
  } catch {
    fixtures = null;
  }
  if (databaseReady) fixtures = await createAuthFixtures();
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
  if (fixtures) await removeAuthFixtures(fixtures);
});

test('POST /staff rejects unauthenticated requests with 401', async () => {
  const res = await fetch(`${baseUrl}/staff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'New Cashier', role: 'cashier', pin: '4321' }),
  });
  assert.equal(res.status, 401);
});

test('POST /staff rejects non-owner roles with 403', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
  for (const role of ['manager', 'cashier', 'stock_clerk']) {
    const res = await fetch(`${baseUrl}/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${makeAccessToken(role)}`,
      },
      body: JSON.stringify({ fullName: 'Blocked Staff', role: 'cashier', pin: '4321' }),
    });
    assert.equal(res.status, 403, `Expected 403 for role=${role}`);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'FORBIDDEN');
  }
});

test('POST /staff validates role, credentials, and PIN rules for owner', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
  const ownerHeader = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${makeAccessToken('owner')}`,
  };

  const invalidCases = [
    { name: 'disallowed owner role', payload: { fullName: 'Second Owner', role: 'owner', email: 'a@b.co', password: 'Password123!' } },
    { name: 'disallowed admin literal', payload: { fullName: 'Admin Literal', role: 'admin', email: 'a@b.co', password: 'Password123!' } },
    { name: 'manager missing email', payload: { fullName: 'Admin One', role: 'manager', password: 'Password123!' } },
    { name: 'manager missing password', payload: { fullName: 'Admin One', role: 'manager', email: 'admin1@shop.co' } },
    { name: 'manager short password', payload: { fullName: 'Admin One', role: 'manager', email: 'admin1@shop.co', password: 'short' } },
    { name: 'cashier missing pin', payload: { fullName: 'Cashier New', role: 'cashier' } },
    { name: 'cashier non-numeric pin', payload: { fullName: 'Cashier New', role: 'cashier', pin: 'abcd' } },
    { name: 'cashier too short pin', payload: { fullName: 'Cashier New', role: 'cashier', pin: '123' } },
  ];

  for (const tc of invalidCases) {
    const res = await fetch(`${baseUrl}/staff`, {
      method: 'POST',
      headers: ownerHeader,
      body: JSON.stringify(tc.payload),
    });
    assert.equal(res.status, 400, `Expected 400 for case: ${tc.name}`);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  }
});
