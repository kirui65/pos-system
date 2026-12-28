import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Server } from 'http';
import { app } from '../src/app';
import { env } from '../src/config/env';
import { createPlatformToken, createToken } from '../src/utils/tokens';
import { pool } from '../src/db/pool';
import { AuthFixtures, createAuthFixtures, removeAuthFixtures } from './helpers/auth-fixtures';

let server: Server;
let baseUrl: string;
let fixtures: AuthFixtures | null = null;
const registeredBusinessIds: string[] = [];

function makeShopToken(role: string, userId?: string) {
  const resolvedUserId = userId ?? fixtures?.userIds[role] ?? randomUUID();
  return createToken(
    {
      userId: resolvedUserId,
      businessId: fixtures?.businessId ?? randomUUID(),
      shopId: fixtures?.firstShopId ?? randomUUID(),
      role,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    300,
  );
}

function makePlatformToken() {
  return createPlatformToken(
    {
      adminId: fixtures?.platformAdminId ?? randomUUID(),
      email: fixtures ? `platform-${fixtures.platformAdminId}@test.invalid` : 'platform@pos.local',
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
  for (const businessId of registeredBusinessIds) {
    await pool.query(
      'DELETE FROM refresh_tokens WHERE user_id IN (SELECT id FROM users WHERE business_id = $1)',
      [businessId],
    );
    await pool.query('DELETE FROM users WHERE business_id = $1', [businessId]);
    await pool.query('DELETE FROM shops WHERE business_id = $1', [businessId]);
    await pool.query('DELETE FROM businesses WHERE id = $1', [businessId]);
  }
  if (fixtures) await removeAuthFixtures(fixtures);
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

    const resCreateShop = await fetch(`${baseUrl}/platform/shops`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ businessName: 'Blocked', shopName: 'Blocked' }),
    });
    assert.equal(resCreateShop.status, 401, `Role ${role} should be rejected on POST /platform/shops`);

    const resCreateAdmin = await fetch(`${baseUrl}/platform/admins`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        businessId: randomUUID(),
        fullName: 'Blocked Admin',
        email: 'blocked@example.test',
        password: 'StrongPassword1!',
      }),
    });
    assert.equal(resCreateAdmin.status, 401, `Role ${role} should be rejected on POST /platform/admins`);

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

test('Roles: Cashier is blocked from admin endpoints and cannot read another branch sale', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${makeShopToken('cashier', fixtures.userIds.cashier)}`,
  };
  const someId = randomUUID();

  const forbiddenRequests: Array<[string, string, unknown?]> = [
    ['POST', '/inventory/adjust', { productId: someId, quantityChange: 5, type: 'receive' }],
    ['POST', '/products', { name: 'Milk', sellingPriceMinor: 9000 }],
    ['POST', `/sales/${someId}/void`, { reason: 'Attempted void' }],
    ['POST', `/sales/${someId}/refund`, { reason: 'Attempted refund' }],
    ['GET', '/reports/summary'],
    ['GET', '/staff'],
    ['GET', '/shops'],
    ['GET', '/inventory'],
    ['GET', '/inventory/low-stock'],
    ['PATCH', `/staff/${someId}/status`, { isActive: false }],
    ['POST', '/auth/switch-shop', { shopId: fixtures.secondShopId }],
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

  const otherBranchSale = await fetch(`${baseUrl}/sales/${fixtures.crossShopSaleId}`, { headers });
  assert.equal(otherBranchSale.status, 404);
  const otherBusinessSale = await fetch(`${baseUrl}/sales/${fixtures.otherSaleId}`, { headers });
  assert.equal(otherBusinessSale.status, 404);

  const productsResponse = await fetch(`${baseUrl}/products`, { headers });
  assert.equal(productsResponse.status, 200);
  const productsData = (await productsResponse.json()) as {
    products: Array<Record<string, unknown> & { id: string; sellingPriceMinor: number; stockQuantity: number }>;
  };
  const product = productsData.products.find((item) => item.id === fixtures.productId);
  assert.ok(product);
  assert.equal(Number(product.sellingPriceMinor), 400);
  assert.equal(Number(product.stockQuantity), 7);
  assert.equal('costPriceMinor' in product, false);
  assert.equal('reorderLevel' in product, false);
});

test('Catalogue: managers can add products with opening stock and duplicate barcodes are rejected', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
  const { businessId, firstShopId } = fixtures;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + makeShopToken('manager'),
  };
  const create = (barcode: string | null) => fetch(baseUrl + '/products', {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'Catalogue test', sku: null, barcode, costPriceMinor: 15000, sellingPriceMinor: 15650 }),
  });

  const created = await create(' 0123456789 ');
  assert.equal(created.status, 201);
  const { product } = await created.json();
  assert.equal(product.barcode, '0123456789');
  assert.equal(Number(product.sellingPriceMinor), 15650);
  const retry = await create('0123456789');
  assert.equal(retry.status, 409);
  assert.equal((await retry.json()).error.code, 'DUPLICATE_BARCODE');

  const stock = await pool.query(
    `SELECT sp.shop_id, sl.quantity::int AS quantity FROM shop_products sp
     JOIN stock_levels sl USING (business_id, product_id, shop_id)
     WHERE sp.business_id = $1 AND sp.product_id = $2 AND sp.is_available`,
    [businessId, product.id],
  );
  assert.deepEqual(stock.rows, [{ shop_id: firstShopId, quantity: 0 }]);
  for (const barcode of [null, '']) {
    const res = await create(barcode);
    assert.equal(res.status, 201);
    assert.equal((await res.json()).product.barcode, null);
  }
});

test('Roles: User cannot deactivate their own account', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
  const userId = fixtures.userIds.owner;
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

test('Roles: Existing sessions stop working after user or shop deactivation', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
  const headers = {
    Authorization: `Bearer ${makeShopToken('cashier', fixtures.userIds.cashier)}`,
  };

  await pool.query('UPDATE users SET is_active = false WHERE id = $1', [fixtures.userIds.cashier]);
  try {
    const inactiveUserResponse = await fetch(`${baseUrl}/auth/me`, { headers });
    assert.equal(inactiveUserResponse.status, 401);
  } finally {
    await pool.query('UPDATE users SET is_active = true WHERE id = $1', [fixtures.userIds.cashier]);
  }

  await pool.query("UPDATE shops SET is_active = false WHERE id = $1", [fixtures.firstShopId]);
  try {
    const inactiveShopResponse = await fetch(`${baseUrl}/auth/me`, { headers });
    assert.equal(inactiveShopResponse.status, 403);
  } finally {
    await pool.query('UPDATE shops SET is_active = true WHERE id = $1', [fixtures.firstShopId]);
  }

  await pool.query("UPDATE businesses SET status = 'suspended' WHERE id = $1", [fixtures.businessId]);
  try {
    const suspendedBusinessResponse = await fetch(`${baseUrl}/auth/me`, { headers });
    assert.equal(suspendedBusinessResponse.status, 403);
  } finally {
    await pool.query("UPDATE businesses SET status = 'active' WHERE id = $1", [fixtures.businessId]);
  }
});

test('Roles: Platform endpoints validate inputs', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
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

test('Roles: Platform owner can register a shop and create its admin account', async (t) => {
  if (!fixtures) return t.skip('PostgreSQL test schema is unavailable.');
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${makePlatformToken()}`,
  };
  const shopResponse = await fetch(`${baseUrl}/platform/shops`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ businessName: 'Platform registration test', shopName: 'First branch' }),
  });
  assert.equal(shopResponse.status, 201);
  const shopData = (await shopResponse.json()) as {
    shop: { id: string; businessId: string };
  };
  registeredBusinessIds.push(shopData.shop.businessId);

  const secondBranchResponse = await fetch(`${baseUrl}/platform/shops`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ businessId: shopData.shop.businessId, shopName: 'Second branch' }),
  });
  assert.equal(secondBranchResponse.status, 201);
  const secondBranchData = (await secondBranchResponse.json()) as { shop: { businessId: string } };
  assert.equal(secondBranchData.shop.businessId, shopData.shop.businessId);

  const adminResponse = await fetch(`${baseUrl}/platform/admins`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      businessId: shopData.shop.businessId,
      fullName: 'Created Admin',
      email: `admin-${shopData.shop.businessId}@test.invalid`,
      password: 'StrongPassword1!',
    }),
  });
  assert.equal(adminResponse.status, 201);
  const adminData = (await adminResponse.json()) as { admin: { role: string; businessId: string } };
  assert.equal(adminData.admin.role, 'owner');
  assert.equal(adminData.admin.businessId, shopData.shop.businessId);
});
