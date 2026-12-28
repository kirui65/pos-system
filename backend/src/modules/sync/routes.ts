import { randomUUID } from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { authenticate, authContext, requireRoles } from '../../middleware/authenticate';
import { HttpError } from '../../utils/httpError';

const syncSaleItemSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  quantity: z.number().positive(),
  unitPriceMinor: z.number().int().nonnegative().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
});

const syncPaymentSchema = z.object({
  method: z.enum(['cash', 'mobile_money']),
  amountMinor: z.number().int().positive(),
  reference: z.string().max(100).optional(),
});

const syncSaleSchema = z.object({
  clientId: z.string().uuid(),
  customerId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  receiptNumber: z.string().max(50).optional(),
  soldAt: z.string().datetime().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
  taxMinor: z.number().int().nonnegative().default(0),
  items: z.array(syncSaleItemSchema).min(1),
  payments: z.array(syncPaymentSchema).min(1),
  notes: z.string().max(500).optional(),
});

const syncCustomerSchema = z.object({
  clientId: z.string().uuid(),
  name: z.string().min(1).max(100),
  phone: z.string().max(25).optional(),
  creditLimitMinor: z.number().int().nonnegative().default(0),
});

const syncPushSchema = z.object({
  deviceId: z.string().uuid().optional(),
  sales: z.array(syncSaleSchema).default([]),
  customers: z.array(syncCustomerSchema).default([]),
});

export const syncRouter = Router();
syncRouter.use(authenticate, requireRoles('owner', 'manager', 'cashier'));

// 1. GET /sync/pull: Retrieve latest catalogs, inventory, and customers modified since a timestamp
syncRouter.get('/sync/pull', async (request, response, next) => {
  try {
    const auth = authContext(response);
    const since = request.query.since ? new Date(String(request.query.since)) : null;
    const hasSince = since !== null && !isNaN(since.getTime());
    const costColumn = auth.role === 'cashier' ? '' : 'p.cost_price_minor AS "costPriceMinor",';
    const reorderColumn = auth.role === 'cashier' ? '' : 'p.reorder_level AS "reorderLevel",';
    const shopProductScope =
      'AND EXISTS (SELECT 1 FROM shop_products sp WHERE sp.shop_id = $2 AND sp.product_id = p.id AND sp.is_available = true)';

    // Products query
    const productsResult = await pool.query(
      `SELECT
         p.id,
         p.category_id AS "categoryId",
         p.name,
         p.sku,
         p.barcode,
         p.unit,
         ${costColumn}
         p.selling_price_minor AS "sellingPriceMinor",
         p.track_stock AS "trackStock",
         ${reorderColumn}
         p.is_active AS "isActive",
         p.version,
         p.updated_at AS "updatedAt",
         p.deleted_at AS "deletedAt"
       FROM products p
       WHERE p.business_id = $1 AND p.is_active = true AND p.deleted_at IS NULL ${shopProductScope}
         ${hasSince ? 'AND p.updated_at >= $3' : ''}
       ORDER BY p.updated_at ASC`,
      hasSince ? [auth.businessId, auth.shopId, since] : [auth.businessId, auth.shopId],
    );

    // Categories query
    const categoriesResult = await pool.query(
      `SELECT
         c.id,
         c.name,
         c.parent_id AS "parentId",
         c.updated_at AS "updatedAt",
         c.deleted_at AS "deletedAt"
       FROM categories c
       WHERE c.business_id = $1
         AND EXISTS (
           SELECT 1
           FROM products p
           JOIN shop_products sp ON sp.product_id = p.id AND sp.business_id = p.business_id
           WHERE p.category_id = c.id AND p.business_id = c.business_id
             AND p.is_active = true AND p.deleted_at IS NULL
             AND sp.shop_id = $2 AND sp.is_available = true
         )
         ${hasSince ? 'AND c.updated_at >= $3' : ''}
       ORDER BY c.updated_at ASC`,
      hasSince ? [auth.businessId, auth.shopId, since] : [auth.businessId, auth.shopId],
    );

    // Stock levels query for the active shop
    const stockResult = await pool.query(
      `SELECT
         sl.id,
         sl.product_id AS "productId",
         sl.variant_id AS "variantId",
         sl.quantity,
         sl.updated_at AS "updatedAt"
       FROM stock_levels sl
       WHERE sl.business_id = $1 AND sl.shop_id = $2
         AND EXISTS (
           SELECT 1 FROM shop_products sp
           WHERE sp.shop_id = sl.shop_id AND sp.product_id = sl.product_id
             AND sp.business_id = sl.business_id AND sp.is_available = true
         )
         ${hasSince ? 'AND sl.updated_at >= $3' : ''}
       ORDER BY sl.updated_at ASC`,
      hasSince ? [auth.businessId, auth.shopId, since] : [auth.businessId, auth.shopId],
    );

    // Customers query
    const customersResult = auth.role === 'cashier' ? { rows: [] } : await pool.query(
      `SELECT
         c.id,
         c.name,
         c.phone,
         c.credit_limit_minor AS "creditLimitMinor",
         c.balance_minor AS "balanceMinor",
         c.client_id AS "clientId",
         c.version,
         c.updated_at AS "updatedAt",
         c.deleted_at AS "deletedAt"
       FROM customers c
       WHERE c.business_id = $1
         ${hasSince ? 'AND c.updated_at >= $2' : ''}
       ORDER BY c.updated_at ASC`,
      hasSince ? [auth.businessId, since] : [auth.businessId],
    );

    // Active shift for this shop if any
    const shiftResult = await pool.query(
      `SELECT
         s.id,
         s.opened_at AS "openedAt",
         s.opening_float_minor AS "openingFloatMinor",
         s.notes,
         u.full_name AS "cashierName"
       FROM shifts s
       JOIN users u ON u.id = s.user_id
       WHERE s.shop_id = $1 AND s.business_id = $2 AND s.closed_at IS NULL
         AND ($3::uuid IS NULL OR s.user_id = $3)
       ORDER BY s.opened_at DESC
       LIMIT 1`,
      auth.role === 'cashier'
        ? [auth.shopId, auth.businessId, auth.userId]
        : [auth.shopId, auth.businessId, null],
    );

    response.json({
      serverTime: new Date().toISOString(),
      shopId: auth.shopId,
      businessId: auth.businessId,
      products: productsResult.rows,
      categories: categoriesResult.rows,
      stockLevels: stockResult.rows,
      customers: customersResult.rows,
      activeShift: shiftResult.rows[0] ?? null,
    });
  } catch (error) {
    next(error);
  }
});

// 2. POST /sync/push: Reconcile offline created sales and customers with idempotency
syncRouter.post('/sync/push', async (request, response, next) => {
  const client = await pool.connect();
  try {
    const auth = authContext(response);
    const body = syncPushSchema.parse(request.body);
    if (auth.role === 'cashier' && body.customers.length) {
      throw new HttpError(403, 'FORBIDDEN', 'Cashiers cannot create customers through offline sync.');
    }

    await client.query('BEGIN');

    const customerResults: Array<{
      clientId: string;
      serverId: string;
      status: 'created' | 'already_synced';
    }> = [];

    // 1. Process offline customers
    for (const cust of body.customers) {
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM customers WHERE client_id = $1 AND business_id = $2',
        [cust.clientId, auth.businessId],
      );

      if (existing.rowCount && existing.rows[0]) {
        customerResults.push({
          clientId: cust.clientId,
          serverId: existing.rows[0].id,
          status: 'already_synced',
        });
        continue;
      }

      const newId = randomUUID();
      await client.query(
        `INSERT INTO customers(id, business_id, name, phone, credit_limit_minor, client_id, device_id, version)
         VALUES($1, $2, $3, $4, $5, $6, $7, 1)`,
        [newId, auth.businessId, cust.name, cust.phone ?? null, cust.creditLimitMinor, cust.clientId, body.deviceId ?? null],
      );

      customerResults.push({
        clientId: cust.clientId,
        serverId: newId,
        status: 'created',
      });
    }

    // 2. Process offline sales
    const saleResults: Array<{
      clientId: string;
      serverId: string;
      receiptNumber: string;
      status: 'created' | 'already_synced' | 'failed';
      error?: string;
    }> = [];

    for (const sale of body.sales) {
      // Check idempotency by clientId
      const existingSale = await client.query<{ id: string; receipt_number: string }>(
        `SELECT id, receipt_number FROM sales
         WHERE client_id = $1 AND business_id = $2 AND shop_id = $3 AND cashier_user_id = $4`,
        [sale.clientId, auth.businessId, auth.shopId, auth.userId],
      );

      if (existingSale.rowCount && existingSale.rows[0]) {
        saleResults.push({
          clientId: sale.clientId,
          serverId: existingSale.rows[0].id,
          receiptNumber: existingSale.rows[0].receipt_number,
          status: 'already_synced',
        });
        continue;
      }

      // Validate products for sale within the authenticated branch
      const productIds = sale.items.map((i) => i.productId);
      const prodsResult = await client.query<{
        id: string;
        name: string;
        cost_price_minor: string;
        selling_price_minor: string;
        track_stock: boolean;
      }>(
        `SELECT id, name, cost_price_minor, selling_price_minor, track_stock
         FROM products
         WHERE id = ANY($1::uuid[]) AND business_id = $2 AND is_active = true AND deleted_at IS NULL
           AND EXISTS (
             SELECT 1 FROM shop_products sp
             WHERE sp.shop_id = $3 AND sp.product_id = products.id AND sp.is_available = true
           )`,
        [productIds, auth.businessId, auth.shopId],
      );

      const prodMap = new Map(prodsResult.rows.map((p) => [p.id, p]));
      let missingProduct = false;
      for (const item of sale.items) {
        if (!prodMap.has(item.productId)) {
          missingProduct = true;
          break;
        }
      }

      if (missingProduct) {
        saleResults.push({
          clientId: sale.clientId,
          serverId: '',
          receiptNumber: '',
          status: 'failed',
          error: 'One or more items in the sale do not exist or were deleted.',
        });
        continue;
      }

      const shiftCheck = await client.query<{ id: string }>(
        `SELECT id FROM shifts
         WHERE business_id = $1 AND shop_id = $2 AND user_id = $3 AND closed_at IS NULL
           AND ($4::uuid IS NULL OR id = $4)`,
        [auth.businessId, auth.shopId, auth.userId, sale.shiftId ?? null],
      );
      if (!shiftCheck.rowCount) {
        saleResults.push({
          clientId: sale.clientId,
          serverId: '',
          receiptNumber: '',
          status: 'failed',
          error: 'An open shift assigned to this user is required for the sale.',
        });
        continue;
      }
      const activeShiftId = shiftCheck.rows[0].id;

      if (sale.customerId) {
        const customer = await client.query(
          'SELECT id FROM customers WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL',
          [sale.customerId, auth.businessId],
        );
        if (!customer.rowCount) {
          saleResults.push({
            clientId: sale.clientId,
            serverId: '',
            receiptNumber: '',
            status: 'failed',
            error: 'Customer is not available in this business.',
          });
          continue;
        }
      }

      // Compute totals using server-authoritative catalog prices
      let calculatedSubtotalMinor = 0;
      const computedItems = sale.items.map((item) => {
        const prod = prodMap.get(item.productId)!;
        const unitPriceMinor = Number(prod.selling_price_minor);
        const unitCostMinor = Number(prod.cost_price_minor);
        const itemDiscountMinor = auth.role === 'cashier' ? 0 : item.discountMinor;
        const lineTotalMinor = Math.round(unitPriceMinor * item.quantity) - itemDiscountMinor;
        calculatedSubtotalMinor += lineTotalMinor;
        return {
          ...item,
          discountMinor: itemDiscountMinor,
          nameSnapshot: prod.name,
          unitPriceMinor,
          unitCostMinor,
          lineTotalMinor,
          trackStock: prod.track_stock,
        };
      });

      const discountMinor = auth.role === 'cashier' ? 0 : sale.discountMinor;
      if (discountMinor > calculatedSubtotalMinor) {
        saleResults.push({
          clientId: sale.clientId,
          serverId: '',
          receiptNumber: '',
          status: 'failed',
          error: 'Discount cannot exceed the sale subtotal.',
        });
        continue;
      }
      const shopResult = await client.query<{ tax_rate_bps: number }>(
        'SELECT tax_rate_bps FROM shops WHERE id = $1 AND business_id = $2 AND is_active = true AND deleted_at IS NULL',
        [auth.shopId, auth.businessId],
      );
      const taxRateBps = shopResult.rows[0]?.tax_rate_bps;
      if (taxRateBps === undefined) {
        saleResults.push({
          clientId: sale.clientId,
          serverId: '',
          receiptNumber: '',
          status: 'failed',
          error: 'The active branch is unavailable.',
        });
        continue;
      }
      const taxMinor = Math.round((calculatedSubtotalMinor - discountMinor) * taxRateBps / 10_000);
      const totalMinor = calculatedSubtotalMinor - discountMinor + taxMinor;
      const paidMinor = sale.payments.reduce((sum, p) => sum + p.amountMinor, 0);
      const changeMinor = paidMinor > totalMinor ? paidMinor - totalMinor : 0;

      const saleId = randomUUID();
      let receiptNumber = sale.receiptNumber;
      if (!receiptNumber) {
        receiptNumber = `RS-OFF-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 90)}`;
      }

      // Check receipt uniqueness for shop, regenerate if needed
      const rcptCheck = await client.query(
        'SELECT id FROM sales WHERE shop_id = $1 AND receipt_number = $2',
        [auth.shopId, receiptNumber],
      );
      if (rcptCheck.rowCount) {
        receiptNumber = `RS-OFF-${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;
      }

      const soldAt = sale.soldAt ? new Date(sale.soldAt) : new Date();

      // Insert sale
      await client.query(
        `INSERT INTO sales(
           id, business_id, shop_id, shift_id, cashier_user_id, device_id,
           customer_id, receipt_number, status, subtotal_minor, discount_minor,
           tax_minor, total_minor, paid_minor, change_minor, sold_at, client_id, version
         ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 1)`,
        [
          saleId,
          auth.businessId,
          auth.shopId,
          activeShiftId,
          auth.userId,
          body.deviceId ?? null,
          sale.customerId ?? null,
          receiptNumber,
          'completed',
          calculatedSubtotalMinor,
          discountMinor,
          taxMinor,
          totalMinor,
          paidMinor,
          changeMinor,
          soldAt,
          sale.clientId,
        ],
      );

      // Insert items and adjust stock
      for (const item of computedItems) {
        const saleItemId = randomUUID();
        await client.query(
          `INSERT INTO sale_items(
             id, sale_id, business_id, product_id, variant_id,
             name_snapshot, quantity, unit_price_minor, unit_cost_minor,
             discount_minor, line_total_minor, client_id, device_id, version
           ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1)`,
          [
            saleItemId,
            saleId,
            auth.businessId,
            item.productId,
            item.variantId ?? null,
            item.nameSnapshot,
            item.quantity,
            item.unitPriceMinor,
            item.unitCostMinor,
            item.discountMinor,
            item.lineTotalMinor,
            randomUUID(),
            body.deviceId ?? null,
          ],
        );

        if (item.trackStock) {
          const stockUpdate = await client.query(
            `UPDATE stock_levels
             SET quantity = quantity - $1, updated_at = now()
             WHERE shop_id = $2 AND product_id = $3 AND (variant_id = $4 OR (variant_id IS NULL AND $4 IS NULL))`,
            [item.quantity, auth.shopId, item.productId, item.variantId ?? null],
          );

          if (!stockUpdate.rowCount) {
            await client.query(
              `INSERT INTO stock_levels(shop_id, product_id, variant_id, business_id, quantity)
               VALUES($1, $2, $3, $4, $5)`,
              [auth.shopId, item.productId, item.variantId ?? null, auth.businessId, -item.quantity],
            );
          }

          await client.query(
            `INSERT INTO stock_movements(
               business_id, shop_id, product_id, variant_id,
               type, quantity_change, unit_cost_minor, reason,
               reference_type, reference_id, created_by_user_id,
               device_id, client_id, version
             ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1)`,
            [
              auth.businessId,
              auth.shopId,
              item.productId,
              item.variantId ?? null,
              'sale',
              -item.quantity,
              item.unitCostMinor,
              `Offline Sale Sync ${receiptNumber}`,
              'sale',
              saleId,
              auth.userId,
              body.deviceId ?? null,
              randomUUID(),
            ],
          );
        }
      }

      // Record payments
      for (const payment of sale.payments) {
        await client.query(
          `INSERT INTO payments(
             id, sale_id, business_id, method, amount_minor, reference,
             client_id, device_id, version
           ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, 1)`,
          [
            randomUUID(),
            saleId,
            auth.businessId,
            payment.method,
            payment.amountMinor,
            payment.reference ?? null,
            randomUUID(),
            body.deviceId ?? null,
          ],
        );
      }

      // Customer credit update if needed
      if (sale.customerId && paidMinor < totalMinor) {
        const debtMinor = totalMinor - paidMinor;
        await client.query(
          `UPDATE customers
           SET balance_minor = balance_minor + $1, updated_at = now()
           WHERE id = $2 AND business_id = $3`,
          [debtMinor, sale.customerId, auth.businessId],
        );
      }

      saleResults.push({
        clientId: sale.clientId,
        serverId: saleId,
        receiptNumber,
        status: 'created',
      });
    }

    await client.query('COMMIT');

    response.json({
      serverTime: new Date().toISOString(),
      processed: {
        customers: customerResults,
        sales: saleResults,
      },
    });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});
