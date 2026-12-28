import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Server } from 'http';
import { app } from '../src/app';
import { env } from '../src/config/env';
import { createPlatformToken, createToken } from '../src/utils/tokens';

let server: Server;
let baseUrl: string;

function makeShopToken(role: string, userId = randomUUID()) {
  return createToken(
    {
      userId,
      businessId: randomUUID(),
      shopId: randomUUID(),
      role,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    300,
  );
}

function makePlatformToken() {
  return createPlatformToken(
    { adminId: randomUUID(), email: 'platform@pos.local' },
    env.JWT_ACCESS_SECRET,
    300,
  );
}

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

test('Roles: Platform owner token cannot access shop sales, products, or stock routes', async () => {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${makePlatformToken()}`,
  };
  const shopEndpoints: Array<[string, string]> = [
    ['GET', '/sales'],
    ['POST', '/sales'],
    ['POST', '/products'],
    ['POST', '/inventory/adjust'],
    ['GET', '/reports/summary'],
    ['GET', '/staff'],
  ];

  for (const [method, path] of shopEndpoints) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify({}) : undefined,
    });
    assert.equal(res.status, 401, `Platform token should be rejected on ${method} ${path}`);
  }
});

test('Roles: Shop user tokens cannot access platform owner routes', async () => {
  const shopId = randomUUID();
  const adminId = randomUUID();

  for (const role of ['owner', 'manager', 'cashier']) {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${makeShopToken(role)}`,
    };
    const resList = await fetch(`${baseUrl}/platform/shops`, { headers });
    assert.equal(resList.status, 401, `Role ${role} should be rejected on GET /platform/shops`);

    const resSuspend = await fetch(`${baseUrl}/platform/shops/${shopId}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(resSuspend.status, 401, `Role ${role} should be rejected on PATCH /platform/shops/:id/status`);

    const resReset = await fetch(`${baseUrl}/platform/admins/${adminId}/reset-password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ password: 'NewStrongPassword1!' }),
    });
    assert.equal(resReset.status, 401, `Role ${role} should be rejected on reset-password`);
  }
});

test('Roles: Cashier is blocked from stock changes, voids, refunds, reports, and staff management', async () => {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${makeShopToken('cashier')}`,
  };
  const someId = randomUUID();

  const forbiddenRequests: Array<[string, string, unknown?]> = [
    ['POST', '/inventory/adjust', { productId: someId, quantityChange: 5, type: 'receive' }],
    ['POST', '/products', { name: 'Milk', sellingPriceMinor: 9000 }],
    ['POST', `/sales/${someId}/void`, { reason: 'Attempted void' }],
    ['POST', `/sales/${someId}/refund`, { reason: 'Attempted refund' }],
    ['GET', '/reports/summary'],
    ['GET', '/staff'],
    ['PATCH', `/staff/${someId}/status`, { isActive: false }],
  ];

  for (const [method, path, body] of forbiddenRequests) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, 403, `Cashier should receive 403 on ${method} ${path}`);
    const data = (await res.json()) as { error: { code: string } };
    assert.equal(data.error.code, 'FORBIDDEN');
  }
});

test('Roles: User cannot deactivate their own account', async () => {
  const userId = randomUUID();
  const res = await fetch(`${baseUrl}/staff/${userId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${makeShopToken('owner', userId)}`,
    },
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(res.status, 400);
  const data = (await res.json()) as { error: { code: string } };
  assert.equal(data.error.code, 'CANNOT_DEACTIVATE_SELF');
});

test('Roles: Platform endpoints validate inputs', async () => {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${makePlatformToken()}`,
  };
  const resBadStatus = await fetch(`${baseUrl}/platform/shops/${randomUUID()}/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ isActive: 'yes' }),
  });
  assert.equal(resBadStatus.status, 400);

  const resShortPwd = await fetch(`${baseUrl}/platform/admins/${randomUUID()}/reset-password`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ password: 'short' }),
  });
  assert.equal(resShortPwd.status, 400);
});
