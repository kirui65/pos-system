import { randomUUID } from 'node:crypto';
import { pool } from '../../src/db/pool';

export interface AuthFixtures {
  businessId: string;
  firstShopId: string;
  secondShopId: string;
  secondDeviceId: string;
  userIds: Record<string, string>;
  crossShopSaleId: string;
  productId: string;
  otherBusinessId: string;
  otherShopId: string;
  otherSaleId: string;
  otherDeviceId: string;
  platformAdminId: string;
}

export async function createAuthFixtures(): Promise<AuthFixtures> {
  const fixtures: AuthFixtures = {
    businessId: randomUUID(),
    firstShopId: randomUUID(),
    secondShopId: randomUUID(),
    secondDeviceId: randomUUID(),
    userIds: {},
    crossShopSaleId: randomUUID(),
    productId: randomUUID(),
    otherBusinessId: randomUUID(),
    otherShopId: randomUUID(),
    otherSaleId: randomUUID(),
    otherDeviceId: randomUUID(),
    platformAdminId: randomUUID(),
  };
  const roles = ['owner', 'manager', 'cashier', 'stock_clerk'];
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query(
      "INSERT INTO businesses(id, name, status) VALUES($1, 'Auth test business', 'active')",
      [fixtures.businessId],
    );
    await client.query(
      `INSERT INTO shops(id, business_id, name) VALUES
       ($1, $3, 'Auth test branch one'),
       ($2, $3, 'Auth test branch two')`,
      [fixtures.firstShopId, fixtures.secondShopId, fixtures.businessId],
    );
    await client.query(
      `INSERT INTO devices(id, business_id, shop_id, name, device_fingerprint)
       VALUES($1, $2, $3, 'Auth test device', $4)`,
      [
        fixtures.secondDeviceId,
        fixtures.businessId,
        fixtures.secondShopId,
        `AUTH-${fixtures.secondDeviceId}`,
      ],
    );

    for (const role of roles) {
      const userId = randomUUID();
      fixtures.userIds[role] = userId;
      await client.query(
        `INSERT INTO users(id, business_id, full_name, role)
       VALUES($1, $2, $3, $4)`,
        [userId, fixtures.businessId, `Auth test ${role}`, role],
      );
      await client.query(
        'INSERT INTO user_shops(user_id, shop_id, business_id) VALUES($1, $2, $3)',
        [userId, fixtures.firstShopId, fixtures.businessId],
      );
    }

    await client.query(
      `INSERT INTO products(id, business_id, name, cost_price_minor, selling_price_minor)
       VALUES($1, $2, 'Auth test product', 250, 400)`,
      [fixtures.productId, fixtures.businessId],
    );
    await client.query(
      'INSERT INTO shop_products(shop_id, product_id, business_id) VALUES($1, $2, $3)',
      [fixtures.firstShopId, fixtures.productId, fixtures.businessId],
    );
    await client.query(
      'INSERT INTO stock_levels(shop_id, product_id, business_id, quantity) VALUES($1, $2, $3, 7)',
      [fixtures.firstShopId, fixtures.productId, fixtures.businessId],
    );

    await client.query(
      `INSERT INTO sales(id, business_id, shop_id, cashier_user_id, device_id, receipt_number)
     VALUES($1, $2, $3, $4, $5, $6)`,
      [
        fixtures.crossShopSaleId,
        fixtures.businessId,
        fixtures.secondShopId,
        fixtures.userIds.cashier,
        fixtures.secondDeviceId,
        `AUTH-${fixtures.crossShopSaleId}`,
      ],
    );
    await client.query(
      "INSERT INTO businesses(id, name, status) VALUES($1, 'Other auth test business', 'active')",
      [fixtures.otherBusinessId],
    );
    await client.query(
      "INSERT INTO shops(id, business_id, name) VALUES($1, $2, 'Other auth test branch')",
      [fixtures.otherShopId, fixtures.otherBusinessId],
    );
    await client.query(
      `INSERT INTO devices(id, business_id, shop_id, name, device_fingerprint)
       VALUES($1, $2, $3, 'Other auth test device', $4)`,
      [
        fixtures.otherDeviceId,
        fixtures.otherBusinessId,
        fixtures.otherShopId,
        `AUTH-${fixtures.otherDeviceId}`,
      ],
    );
    const otherCashierId = randomUUID();
    await client.query(
      `INSERT INTO users(id, business_id, full_name, role)
       VALUES($1, $2, 'Other auth test cashier', 'cashier')`,
      [otherCashierId, fixtures.otherBusinessId],
    );
    await client.query(
      'INSERT INTO sales(id, business_id, shop_id, cashier_user_id, device_id, receipt_number) VALUES($1, $2, $3, $4, $5, $6)',
      [
        fixtures.otherSaleId,
        fixtures.otherBusinessId,
        fixtures.otherShopId,
        otherCashierId,
        fixtures.otherDeviceId,
        `AUTH-${fixtures.otherSaleId}`,
      ],
    );
    await client.query(
      `INSERT INTO super_admins(id, email, password_hash)
       VALUES($1, $2, 'not-used-by-token-auth')`,
      [fixtures.platformAdminId, `platform-${fixtures.platformAdminId}@test.invalid`],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return fixtures;
}

export async function removeAuthFixtures(fixtures: AuthFixtures): Promise<void> {
  await pool.query('DELETE FROM super_admins WHERE id = $1', [fixtures.platformAdminId]);
  await pool.query('DELETE FROM sales WHERE business_id = $1', [fixtures.businessId]);
  await pool.query('DELETE FROM stock_levels WHERE business_id = $1', [fixtures.businessId]);
  await pool.query('DELETE FROM shop_products WHERE business_id = $1', [fixtures.businessId]);
  await pool.query('DELETE FROM products WHERE business_id = $1', [fixtures.businessId]);
  await pool.query('DELETE FROM sales WHERE business_id = $1', [fixtures.otherBusinessId]);
  await pool.query('DELETE FROM devices WHERE id = $1', [fixtures.otherDeviceId]);
  await pool.query('DELETE FROM users WHERE business_id = $1', [fixtures.otherBusinessId]);
  await pool.query('DELETE FROM shops WHERE business_id = $1', [fixtures.otherBusinessId]);
  await pool.query('DELETE FROM businesses WHERE id = $1', [fixtures.otherBusinessId]);
  await pool.query('DELETE FROM devices WHERE id = $1', [fixtures.secondDeviceId]);
  await pool.query('DELETE FROM user_shops WHERE business_id = $1', [fixtures.businessId]);
  await pool.query('DELETE FROM users WHERE business_id = $1', [fixtures.businessId]);
  await pool.query('DELETE FROM shops WHERE business_id = $1', [fixtures.businessId]);
  await pool.query('DELETE FROM businesses WHERE id = $1', [fixtures.businessId]);
}
