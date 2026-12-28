import bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { pool } from '../../db/pool';
import { authenticatePlatform, platformAuthContext } from '../../middleware/authenticate';
import { HttpError } from '../../utils/httpError';
import { createPlatformToken } from '../../utils/tokens';

const platformAccessLifetimeSeconds = 2 * 60 * 60;

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const shopStatusSchema = z.object({
  isActive: z.boolean(),
});

const createShopSchema = z.object({
  businessId: z.string().uuid().optional(),
  businessName: z.string().trim().min(1).max(160).optional(),
  shopName: z.string().trim().min(1).max(160),
  address: z.string().trim().max(250).optional(),
  phone: z.string().trim().max(40).optional(),
}).refine((input) => input.businessId || input.businessName, {
  path: ['businessName'],
  message: 'Choose an existing business or enter a new business name.',
});

const createAdminSchema = z.object({
  businessId: z.string().uuid(),
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
});

const resetPasswordSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const uuidSchema = z.string().uuid();

export const platformRouter = Router();

platformRouter.post('/platform/auth/login', async (request, response, next) => {
  try {
    const input = loginSchema.parse(request.body);
    const result = await pool.query<{ id: string; email: string; password_hash: string }>(
      'SELECT id, email, password_hash FROM super_admins WHERE LOWER(email) = $1 LIMIT 1',
      [input.email.toLowerCase()],
    );
    const admin = result.rows[0];
    if (!admin || !(await bcrypt.compare(input.password, admin.password_hash))) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const accessToken = createPlatformToken(
      { adminId: admin.id, email: admin.email },
      env.JWT_ACCESS_SECRET,
      platformAccessLifetimeSeconds,
    );

    response.status(200).json({
      accessToken,
      admin: { id: admin.id, email: admin.email },
    });
  } catch (error) { next(error); }
});

platformRouter.get('/platform/auth/me', authenticatePlatform, (_request, response) => {
  const admin = platformAuthContext(response);
  response.json({ admin: { id: admin.adminId, email: admin.email } });
});

platformRouter.get('/platform/shops', authenticatePlatform, async (_request, response, next) => {
  try {
    const [shopsRes, adminsRes] = await Promise.all([
      pool.query<{
        id: string;
        businessId: string;
        businessName: string;
        name: string;
        address: string | null;
        phone: string | null;
        isActive: boolean;
        createdAt: string;
      }>(
        `SELECT
           s.id,
           s.business_id AS "businessId",
           b.name AS "businessName",
           s.name,
           s.address,
           s.phone,
           s.is_active AS "isActive",
           s.created_at AS "createdAt"
         FROM shops s
         JOIN businesses b ON b.id = s.business_id
         WHERE s.deleted_at IS NULL AND b.deleted_at IS NULL
         ORDER BY b.name, s.name`,
      ),
      pool.query<{
        id: string;
        businessId: string;
        fullName: string;
        email: string | null;
        role: string;
        isActive: boolean;
      }>(
        `SELECT
           id,
           business_id AS "businessId",
           full_name AS "fullName",
           email,
           role,
           is_active AS "isActive"
         FROM users
         WHERE role IN ('owner', 'manager') AND deleted_at IS NULL
         ORDER BY
           CASE role WHEN 'owner' THEN 1 ELSE 2 END,
           full_name`,
      ),
    ]);

    const adminsByBusiness = new Map<string, typeof adminsRes.rows>();
    for (const admin of adminsRes.rows) {
      const list = adminsByBusiness.get(admin.businessId) ?? [];
      list.push(admin);
      adminsByBusiness.set(admin.businessId, list);
    }

    response.json({
      shops: shopsRes.rows.map((shop) => ({
        ...shop,
        admins: adminsByBusiness.get(shop.businessId) ?? [],
      })),
    });
  } catch (error) { next(error); }
});

platformRouter.post('/platform/shops', authenticatePlatform, async (request, response, next) => {
  const client = await pool.connect();
  try {
    const input = createShopSchema.parse(request.body);
    const businessId = input.businessId ?? randomUUID();
    let businessName = input.businessName;
    const shopId = randomUUID();
    await client.query('BEGIN');
    if (input.businessId) {
      const businessResult = await client.query<{ name: string }>(
        "SELECT name FROM businesses WHERE id = $1 AND status = 'active' AND deleted_at IS NULL FOR SHARE",
        [input.businessId],
      );
      if (!businessResult.rowCount) {
        throw new HttpError(404, 'BUSINESS_NOT_FOUND', 'Active business not found.');
      }
      businessName = businessResult.rows[0].name;
    } else {
      await client.query(
        'INSERT INTO businesses(id, name, status) VALUES($1, $2, $3)',
        [businessId, businessName, 'active'],
      );
    }
    const result = await client.query(
      `INSERT INTO shops(id, business_id, name, address, phone)
       VALUES($1, $2, $3, $4, $5)
       RETURNING id, business_id AS "businessId", name, address, phone, is_active AS "isActive", created_at AS "createdAt"`,
      [shopId, businessId, input.shopName, input.address ?? null, input.phone ?? null],
    );
    await client.query('COMMIT');
    response.status(201).json({
      shop: { ...result.rows[0], businessName, admins: [] },
    });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

platformRouter.post('/platform/admins', authenticatePlatform, async (request, response, next) => {
  try {
    const input = createAdminSchema.parse(request.body);
    const business = await pool.query(
      "SELECT id FROM businesses WHERE id = $1 AND status = 'active' AND deleted_at IS NULL",
      [input.businessId],
    );
    if (!business.rowCount) throw new HttpError(404, 'BUSINESS_NOT_FOUND', 'Active business not found.');

    const passwordHash = await bcrypt.hash(input.password, 12);
    const userId = randomUUID();
    const result = await pool.query(
      `INSERT INTO users(id, business_id, full_name, email, password_hash, role)
       VALUES($1, $2, $3, $4, $5, 'owner')
       ON CONFLICT (business_id, email) DO NOTHING
       RETURNING id, business_id AS "businessId", full_name AS "fullName", email, role, is_active AS "isActive"`,
      [userId, input.businessId, input.fullName, input.email.toLowerCase(), passwordHash],
    );
    const admin = result.rows[0];
    if (!admin) throw new HttpError(409, 'ADMIN_EXISTS', 'An account with this email already exists in the business.');
    response.status(201).json({ admin });
  } catch (error) { next(error); }
});

platformRouter.patch('/platform/shops/:id/status', authenticatePlatform, async (request, response, next) => {
  let client;
  try {
    const shopId = uuidSchema.parse(request.params.id);
    const { isActive } = shopStatusSchema.parse(request.body);

    client = await pool.connect();
    await client.query('BEGIN');

    const shopResult = await client.query<{
      id: string;
      businessId: string;
      name: string;
      isActive: boolean;
    }>(
      `UPDATE shops
       SET is_active = $1, updated_at = now()
       WHERE id = $2 AND deleted_at IS NULL
       RETURNING id, business_id AS "businessId", name, is_active AS "isActive"`,
      [isActive, shopId],
    );

    const shop = shopResult.rows[0];
    if (!shop) {
      throw new HttpError(404, 'SHOP_NOT_FOUND', 'Shop not found.');
    }

    // Revoke active refresh tokens for users assigned only to this shop when suspending
    if (!isActive) {
      await client.query(
        `UPDATE refresh_tokens rt
         SET revoked_at = now(), updated_at = now()
         WHERE rt.revoked_at IS NULL
           AND rt.user_id IN (
             SELECT us.user_id
             FROM user_shops us
             WHERE us.shop_id = $1
               AND NOT EXISTS (
                 SELECT 1
                 FROM user_shops other_us
                 JOIN shops other_s ON other_s.id = other_us.shop_id
                 WHERE other_us.user_id = us.user_id
                   AND other_s.is_active = true
                   AND other_s.deleted_at IS NULL
               )
           )`,
        [shopId],
      );
    }

    await client.query('COMMIT');
    response.json({ shop });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally {
    client?.release();
  }
});

platformRouter.post('/platform/admins/:id/reset-password', authenticatePlatform, async (request, response, next) => {
  try {
    const userId = uuidSchema.parse(request.params.id);
    const { password } = resetPasswordSchema.parse(request.body);

    const passwordHash = await bcrypt.hash(password, 12);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query<{
        id: string;
        fullName: string;
        email: string | null;
        role: string;
        businessId: string;
      }>(
        `UPDATE users
         SET password_hash = $1, updated_at = now()
         WHERE id = $2 AND role IN ('owner', 'manager') AND deleted_at IS NULL
         RETURNING id, full_name AS "fullName", email, role, business_id AS "businessId"`,
        [passwordHash, userId],
      );
      const adminUser = result.rows[0];
      if (!adminUser) {
        throw new HttpError(404, 'ADMIN_NOT_FOUND', 'Admin account not found.');
      }

      // Force re-login by revoking existing refresh tokens
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now(), updated_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [userId],
      );

      await client.query('COMMIT');
      response.json({ admin: adminUser, message: 'Password reset and existing sessions revoked.' });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (error) { next(error); }
});
