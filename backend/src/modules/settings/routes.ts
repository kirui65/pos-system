import bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { authenticate, authContext, requireRoles } from '../../middleware/authenticate';
import { HttpError } from '../../utils/httpError';

const updateShopSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  address: z.string().max(200).optional(),
  phone: z.string().max(40).optional(),
  receiptFooter: z.string().max(200).optional(),
  taxRateBps: z.number().int().nonnegative().optional(),
});

const createStaffSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Full name is required.').max(120),
    role: z.enum(['manager', 'cashier']),
    email: z.string().trim().email('Enter a valid email address.').max(255).optional().or(z.literal('')),
    phone: z.string().trim().max(40).optional().or(z.literal('')),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(128).optional(),
    pin: z.string().regex(/^\d{4,12}$/, 'PIN must be 4 to 12 digits.').optional(),
    shopIds: z.array(z.string().uuid()).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === 'manager') {
      if (!data.email) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['email'],
          message: 'Email address is required for admin accounts.',
        });
      }
      if (!data.password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'Password is required for admin accounts.',
        });
      }
    } else if (!data.pin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pin'],
        message: 'Security PIN is required for cashier accounts.',
      });
    }
  });

export const settingsRouter = Router();
settingsRouter.use(authenticate);

settingsRouter.get('/settings', requireRoles('owner', 'manager'), async (_request, response, next) => {
  try {
    const auth = authContext(response);
    const [bizRes, shopRes] = await Promise.all([
      pool.query('SELECT id, name, phone, email, status FROM businesses WHERE id = $1', [auth.businessId]),
      pool.query(
        `SELECT id, name, address, phone, currency_code AS "currencyCode", tax_rate_bps AS "taxRateBps", receipt_footer AS "receiptFooter"
         FROM shops WHERE id = $1 AND business_id = $2`,
        [auth.shopId, auth.businessId],
      ),
    ]);

    response.json({
      business: bizRes.rows[0],
      shop: shopRes.rows[0],
    });
  } catch (error) { next(error); }
});

settingsRouter.patch('/settings/shop', requireRoles('owner', 'manager'), async (request, response, next) => {
  try {
    const auth = authContext(response);
    if (!['owner', 'manager'].includes(auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only managers can update shop settings.');
    }

    const input = updateShopSchema.parse(request.body);
    const updates: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (input.name !== undefined) { updates.push(`name = $${idx++}`); values.push(input.name); }
    if (input.address !== undefined) { updates.push(`address = $${idx++}`); values.push(input.address); }
    if (input.phone !== undefined) { updates.push(`phone = $${idx++}`); values.push(input.phone); }
    if (input.receiptFooter !== undefined) { updates.push(`receipt_footer = $${idx++}`); values.push(input.receiptFooter); }
    if (input.taxRateBps !== undefined) { updates.push(`tax_rate_bps = $${idx++}`); values.push(input.taxRateBps); }

    if (!updates.length) {
      throw new HttpError(400, 'NO_CHANGES', 'Provide at least one setting field to update.');
    }

    values.push(auth.shopId, auth.businessId);
    const result = await pool.query(
      `UPDATE shops
       SET ${updates.join(', ')}, updated_at = now()
       WHERE id = $${idx++} AND business_id = $${idx++}
       RETURNING id, name, address, phone, currency_code AS "currencyCode", tax_rate_bps AS "taxRateBps", receipt_footer AS "receiptFooter"`,
      values,
    );

    response.json({ shop: result.rows[0] });
  } catch (error) { next(error); }
});

settingsRouter.get('/staff', requireRoles('owner', 'manager'), async (_request, response, next) => {
  try {
    const auth = authContext(response);
    if (!['owner', 'manager'].includes(auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only admins (owners or managers) can view staff accounts.');
    }
    const result = await pool.query(
      `SELECT
         u.id,
         u.full_name AS "fullName",
         u.email,
         u.phone,
         u.role,
         u.is_active AS "isActive",
         u.created_at AS "createdAt",
         COALESCE(ARRAY_AGG(us.shop_id) FILTER (WHERE us.shop_id IS NOT NULL), '{}') AS "shopIds"
       FROM users u
       LEFT JOIN user_shops us ON us.user_id = u.id AND us.business_id = u.business_id
       WHERE u.business_id = $1 AND u.deleted_at IS NULL
       GROUP BY u.id
       ORDER BY
         CASE u.role
           WHEN 'owner' THEN 1
           WHEN 'manager' THEN 2
           WHEN 'cashier' THEN 3
           ELSE 4
         END,
         u.full_name`,
      [auth.businessId],
    );

    response.json({ staff: result.rows });
  } catch (error) { next(error); }
});

settingsRouter.post('/staff', requireRoles('owner'), async (request, response, next) => {
  try {
    const auth = authContext(response);
    if (auth.role !== 'owner') {
      throw new HttpError(403, 'FORBIDDEN', 'Only the business owner can create staff accounts.');
    }

    const input = createStaffSchema.parse(request.body);
    const normalizedEmail = input.email ? input.email.toLowerCase() : null;
    const normalizedPhone = input.phone ? input.phone : null;

    // Hash credentials before acquiring a database connection/transaction
    const passwordHash =
      input.role === 'manager' && input.password
        ? await bcrypt.hash(input.password, 12)
        : null;
    const pinHash =
      input.role === 'cashier' && input.pin
        ? await bcrypt.hash(input.pin, 12)
        : null;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (normalizedEmail) {
        const existingEmail = await client.query<{ id: string }>(
          'SELECT id FROM users WHERE business_id = $1 AND LOWER(email) = $2 LIMIT 1',
          [auth.businessId, normalizedEmail],
        );
        if (existingEmail.rowCount) {
          throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email address already exists.');
        }
      }

      let assignedShopIds: string[];
      if (input.shopIds && input.shopIds.length > 0) {
        const uniqueShopIds = Array.from(new Set(input.shopIds));
        const validShops = await client.query<{ id: string }>(
          `SELECT id
           FROM shops
           WHERE business_id = $1
             AND id = ANY($2::uuid[])
             AND is_active = true
             AND deleted_at IS NULL`,
          [auth.businessId, uniqueShopIds],
        );
        if (validShops.rows.length !== uniqueShopIds.length) {
          throw new HttpError(400, 'INVALID_SHOP', 'One or more selected branches are invalid or inactive.');
        }
        assignedShopIds = uniqueShopIds;
      } else if (input.role === 'cashier') {
        const defaultShop = await client.query<{ id: string }>(
          `SELECT id
           FROM shops
           WHERE business_id = $1 AND id = $2 AND is_active = true AND deleted_at IS NULL`,
          [auth.businessId, auth.shopId],
        );
        if (!defaultShop.rowCount) {
          throw new HttpError(400, 'INVALID_SHOP', 'Select at least one active branch for this cashier.');
        }
        assignedShopIds = [auth.shopId];
      } else {
        const allShops = await client.query<{ id: string }>(
          `SELECT id
           FROM shops
           WHERE business_id = $1 AND is_active = true AND deleted_at IS NULL
           ORDER BY created_at`,
          [auth.businessId],
        );
        assignedShopIds = allShops.rows.map((row) => row.id);
      }

      const userId = randomUUID();
      const createdRes = await client.query<{
        id: string;
        fullName: string;
        email: string | null;
        phone: string | null;
        role: string;
        isActive: boolean;
        createdAt: string;
      }>(
        `INSERT INTO users (id, business_id, full_name, email, phone, password_hash, pin_hash, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
         RETURNING
           id,
           full_name AS "fullName",
           email,
           phone,
           role,
           is_active AS "isActive",
           created_at AS "createdAt"`,
        [userId, auth.businessId, input.fullName, normalizedEmail, normalizedPhone, passwordHash, pinHash, input.role],
      );

      for (const shopId of assignedShopIds) {
        await client.query(
          'INSERT INTO user_shops (user_id, shop_id, business_id) VALUES ($1, $2, $3)',
          [userId, shopId, auth.businessId],
        );
      }

      await client.query('COMMIT');

      response.status(201).json({
        member: {
          ...createdRes.rows[0],
          shopIds: assignedShopIds,
        },
      });
    } catch (err: unknown) {
      await client.query('ROLLBACK');
      const pgError = err as { code?: string };
      if (pgError?.code === '23505') {
        throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email address already exists.');
      }
      throw err;
    } finally {
      client.release();
    }
  } catch (error) { next(error); }
});

const updateStaffStatusSchema = z.object({
  isActive: z.boolean(),
});

settingsRouter.patch('/staff/:id/status', requireRoles('owner', 'manager'), async (request, response, next) => {
  let client;
  try {
    const auth = authContext(response);
    if (!['owner', 'manager'].includes(auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only admins (owners or managers) can manage staff accounts.');
    }

    const staffId = z.string().uuid().parse(request.params.id);
    const { isActive } = updateStaffStatusSchema.parse(request.body);

    if (staffId === auth.userId && !isActive) {
      throw new HttpError(400, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account.');
    }

    client = await pool.connect();
    await client.query('BEGIN');

    const targetRes = await client.query<{ id: string; role: string }>(
      'SELECT id, role FROM users WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL',
      [staffId, auth.businessId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      throw new HttpError(404, 'STAFF_NOT_FOUND', 'Staff account not found.');
    }
    if (target.role === 'owner') {
      throw new HttpError(403, 'FORBIDDEN', 'Owner accounts cannot be deactivated here.');
    }
    if (auth.role === 'manager' && target.role !== 'cashier') {
      throw new HttpError(403, 'FORBIDDEN', 'Managers can only deactivate or reactivate cashier accounts.');
    }

    const updatedRes = await client.query<{
      id: string;
      fullName: string;
      email: string | null;
      phone: string | null;
      role: string;
      isActive: boolean;
    }>(
      `UPDATE users
       SET is_active = $1, updated_at = now()
       WHERE id = $2 AND business_id = $3
       RETURNING
         id,
         full_name AS "fullName",
         email,
         phone,
         role,
         is_active AS "isActive"`,
      [isActive, staffId, auth.businessId],
    );

    if (!isActive) {
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now(), updated_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [staffId],
      );
    }

    await client.query('COMMIT');
    response.json({ member: updatedRes.rows[0] });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally {
    client?.release();
  }
});
