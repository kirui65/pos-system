import { randomUUID } from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { authenticate, authContext, requireRoles } from '../../middleware/authenticate';
import { HttpError } from '../../utils/httpError';

const saleItemInputSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  quantity: z.number().positive(),
  unitPriceMinor: z.number().int().nonnegative().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
});

const paymentInputSchema = z.object({
  method: z.enum(['cash', 'mobile_money']),
  amountMinor: z.number().int().positive(),
  reference: z.string().max(100).optional(),
});

const createSaleSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
  items: z.array(saleItemInputSchema).min(1),
  payments: z.array(paymentInputSchema).min(1),
  notes: z.string().max(500).optional(),
});

const reverseSaleSchema = z.object({
  reason: z.string().trim().min(1, 'Provide a reason.').max(250).optional(),
});

export const salesRouter = Router();
salesRouter.use(authenticate);

salesRouter.get('/sales', requireRoles('owner', 'manager', 'cashier'), async (request, response, next) => {
  try {
    const auth = authContext(response);
    const limit = Math.min(Math.max(Number(request.query.limit) || 20, 1), 100);
    const offset = Math.max(Number(request.query.offset) || 0, 0);
    const isCashier = auth.role === 'cashier';

    const params: unknown[] = [auth.businessId, auth.shopId];
    const cashierClause = isCashier ? `AND s.cashier_user_id = $${params.push(auth.userId)}` : '';
    const limitIdx = params.push(limit);
    const offsetIdx = params.push(offset);

    const result = await pool.query<{
      id: string;
      receiptNumber: string;
      subtotalMinor: number;
      discountMinor: number;
      taxMinor: number;
      totalMinor: number;
      paidMinor: number;
      changeMinor: number;
      status: string;
      soldAt: string;
      cashierName: string;
      customerName: string | null;
      itemsCount: number;
      paymentMethods: string;
    }>(
      `SELECT
         s.id,
         s.receipt_number AS "receiptNumber",
         s.subtotal_minor AS "subtotalMinor",
         s.discount_minor AS "discountMinor",
         s.tax_minor AS "taxMinor",
         s.total_minor AS "totalMinor",
         s.paid_minor AS "paidMinor",
         s.change_minor AS "changeMinor",
         s.status,
         s.sold_at AS "soldAt",
         u.full_name AS "cashierName",
         c.name AS "customerName",
         (SELECT count(*)::int FROM sale_items si WHERE si.sale_id = s.id AND si.business_id = s.business_id) AS "itemsCount",
         COALESCE((SELECT string_agg(DISTINCT p.method, ', ') FROM payments p WHERE p.sale_id = s.id AND p.business_id = s.business_id), 'None') AS "paymentMethods"
       FROM sales s
       JOIN users u ON u.id = s.cashier_user_id
       LEFT JOIN customers c ON c.id = s.customer_id AND c.business_id = s.business_id
       WHERE s.business_id = $1 AND s.shop_id = $2 AND s.deleted_at IS NULL ${cashierClause}
       ORDER BY s.sold_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params,
    );

    const countParams: unknown[] = [auth.businessId, auth.shopId];
    const countCashierClause = isCashier ? `AND cashier_user_id = $${countParams.push(auth.userId)}` : '';
    const countResult = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM sales
       WHERE business_id = $1 AND shop_id = $2 AND deleted_at IS NULL ${countCashierClause}`,
      countParams,
    );

    response.json({
      sales: result.rows,
      total: Number(countResult.rows[0]?.count || 0),
      limit,
      offset,
    });
  } catch (error) { next(error); }
});

salesRouter.get('/sales/:id', requireRoles('owner', 'manager', 'cashier'), async (request, response, next) => {
  try {
    const auth = authContext(response);
    const params: unknown[] = [request.params.id, auth.businessId, auth.shopId];
    const cashierClause = auth.role === 'cashier' ? `AND s.cashier_user_id = $${params.push(auth.userId)}` : '';

    const saleResult = await pool.query(
      `SELECT
         s.id,
         s.receipt_number AS "receiptNumber",
         s.subtotal_minor AS "subtotalMinor",
         s.discount_minor AS "discountMinor",
         s.tax_minor AS "taxMinor",
         s.total_minor AS "totalMinor",
         s.paid_minor AS "paidMinor",
         s.change_minor AS "changeMinor",
         s.status,
         s.sold_at AS "soldAt",
         u.full_name AS "cashierName",
         c.name AS "customerName",
         sh.name AS "shopName"
       FROM sales s
       JOIN users u ON u.id = s.cashier_user_id
       JOIN shops sh ON sh.id = s.shop_id
       LEFT JOIN customers c ON c.id = s.customer_id AND c.business_id = s.business_id
       WHERE s.id = $1 AND s.business_id = $2 AND s.shop_id = $3 AND s.deleted_at IS NULL ${cashierClause}`,
      params,
    );

    const sale = saleResult.rows[0];
    if (!sale) throw new HttpError(404, 'SALE_NOT_FOUND', 'Sale not found.');

    const itemsResult = await pool.query(
      `SELECT
         si.id,
         si.product_id AS "productId",
         si.name_snapshot AS "name",
         si.quantity,
         si.unit_price_minor AS "unitPriceMinor",
         si.discount_minor AS "discountMinor",
         si.line_total_minor AS "lineTotalMinor"
       FROM sale_items si
       WHERE si.sale_id = $1 AND si.business_id = $2
       ORDER BY si.created_at ASC`,
      [sale.id, auth.businessId],
    );

    const paymentsResult = await pool.query(
      `SELECT
         p.id,
         p.method,
         p.amount_minor AS "amountMinor",
         p.reference
       FROM payments p
       WHERE p.sale_id = $1 AND p.business_id = $2
       ORDER BY p.created_at ASC`,
      [sale.id, auth.businessId],
    );

    response.json({
      sale: {
        ...sale,
        items: itemsResult.rows,
        payments: paymentsResult.rows,
      },
    });
  } catch (error) { next(error); }
});

salesRouter.post('/sales', requireRoles('owner', 'manager', 'cashier'), async (request, response, next) => {
  const client = await pool.connect();
  try {
    const auth = authContext(response);
    const input = createSaleSchema.parse(request.body);

    await client.query('BEGIN');

    // 0. Every seller (admin/owner or cashier) must have an open shift for this shop
    const shiftQuery = input.shiftId
      ? client.query<{ id: string }>(
          `SELECT id
           FROM shifts
           WHERE id = $1 AND business_id = $2 AND shop_id = $3 AND user_id = $4 AND closed_at IS NULL`,
          [input.shiftId, auth.businessId, auth.shopId, auth.userId],
        )
      : client.query<{ id: string }>(
          `SELECT id
           FROM shifts
           WHERE business_id = $1 AND shop_id = $2 AND user_id = $3 AND closed_at IS NULL
           ORDER BY opened_at DESC
           LIMIT 1`,
          [auth.businessId, auth.shopId, auth.userId],
        );
    const activeShiftResult = await shiftQuery;
    const activeShift = activeShiftResult.rows[0];
    if (!activeShift) {
      throw new HttpError(400, 'SHIFT_REQUIRED', 'Open a shift with an opening float before recording a sale.');
    }

    // 1. Fetch products info for server-authoritative price & cost snapshots
    const productIds = input.items.map((item) => item.productId);
    const productsResult = await client.query<{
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

    const productMap = new Map(productsResult.rows.map((p) => [p.id, p]));
    for (const item of input.items) {
      if (!productMap.has(item.productId)) {
        throw new HttpError(400, 'PRODUCT_NOT_FOUND', `Product ${item.productId} was not found or is inactive.`);
      }

      if (input.customerId) {
        const customer = await client.query(
          'SELECT id FROM customers WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL',
          [input.customerId, auth.businessId],
        );
        if (!customer.rowCount) throw new HttpError(400, 'CUSTOMER_NOT_FOUND', 'Customer is not available in this business.');
      }
    }

    // 2. Calculate item totals and sale subtotal using authoritative catalog prices
    let calculatedSubtotalMinor = 0;
    const computedItems = input.items.map((item) => {
      const prod = productMap.get(item.productId)!;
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

    const discountMinor = auth.role === 'cashier' ? 0 : input.discountMinor;
    if (discountMinor > calculatedSubtotalMinor) {
      throw new HttpError(400, 'INVALID_DISCOUNT', 'Discount cannot exceed the sale subtotal.');
    }
    const shopResult = await client.query<{ tax_rate_bps: number }>(
      'SELECT tax_rate_bps FROM shops WHERE id = $1 AND business_id = $2 AND is_active = true AND deleted_at IS NULL',
      [auth.shopId, auth.businessId],
    );
    const taxRateBps = shopResult.rows[0]?.tax_rate_bps;
    if (taxRateBps === undefined) {
      throw new HttpError(403, 'SHOP_ACCESS_DENIED', 'The active branch is unavailable.');
    }
    const taxMinor = Math.round((calculatedSubtotalMinor - discountMinor) * taxRateBps / 10_000);
    const totalMinor = calculatedSubtotalMinor - discountMinor + taxMinor;
    if (totalMinor < 0) {
      throw new HttpError(400, 'INVALID_TOTAL', 'Sale total cannot be negative.');
    }

    const paidMinor = input.payments.reduce((sum, p) => sum + p.amountMinor, 0);
    const changeMinor = paidMinor > totalMinor ? paidMinor - totalMinor : 0;

    if (paidMinor < totalMinor && !input.customerId) {
      throw new HttpError(400, 'INSUFFICIENT_PAYMENT', 'Total payment is less than sale total and no customer specified for credit.');
    }

    // 3. Generate receipt number
    const receiptSuffix = `${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 90)}`;
    const receiptNumber = `RS-${receiptSuffix}`;
    const saleId = randomUUID();

    // 4. Insert into sales table
    await client.query(
      `INSERT INTO sales(
         id, business_id, shop_id, shift_id, cashier_user_id, customer_id,
         receipt_number, status, subtotal_minor, discount_minor, tax_minor,
         total_minor, paid_minor, change_minor
       ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        saleId,
        auth.businessId,
        auth.shopId,
        activeShift.id,
        auth.userId,
        input.customerId ?? null,
        receiptNumber,
        'completed',
        calculatedSubtotalMinor,
        discountMinor,
        taxMinor,
        totalMinor,
        paidMinor,
        changeMinor,
      ],
    );

    // 5. Insert line items & adjust stock
    for (const item of computedItems) {
      const saleItemId = randomUUID();
      await client.query(
        `INSERT INTO sale_items(
           id, sale_id, business_id, product_id, variant_id,
           name_snapshot, quantity, unit_price_minor, unit_cost_minor,
           discount_minor, line_total_minor
         ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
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
        ],
      );

      // Stock adjustment if tracked
      if (item.trackStock) {
        // Update stock levels
        const stockUpdate = await client.query(
          `UPDATE stock_levels
           SET quantity = quantity - $1, updated_at = now()
           WHERE shop_id = $2 AND business_id = $5 AND product_id = $3 AND (variant_id = $4 OR (variant_id IS NULL AND $4 IS NULL))`,
          [item.quantity, auth.shopId, item.productId, item.variantId ?? null, auth.businessId],
        );

        if (!stockUpdate.rowCount) {
          await client.query(
            `INSERT INTO stock_levels(shop_id, product_id, variant_id, business_id, quantity)
             VALUES($1, $2, $3, $4, $5)`,
            [auth.shopId, item.productId, item.variantId ?? null, auth.businessId, -item.quantity],
          );
        }

        // Add ledger record to stock_movements
        await client.query(
          `INSERT INTO stock_movements(
             business_id, shop_id, product_id, variant_id,
             type, quantity_change, unit_cost_minor, reason,
             reference_type, reference_id, created_by_user_id
           ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            auth.businessId,
            auth.shopId,
            item.productId,
            item.variantId ?? null,
            'sale',
            -item.quantity,
            item.unitCostMinor,
            `Sale ${receiptNumber}`,
            'sale',
            saleId,
            auth.userId,
          ],
        );
      }
    }

    // 6. Record payments
    for (const payment of input.payments) {
      await client.query(
        `INSERT INTO payments(
           id, sale_id, business_id, method, amount_minor, reference
         ) VALUES($1, $2, $3, $4, $5, $6)`,
        [
          randomUUID(),
          saleId,
          auth.businessId,
          payment.method,
          payment.amountMinor,
          payment.reference ?? null,
        ],
      );
    }

    // 7. Update customer balance if debt/credit
    if (input.customerId && paidMinor < totalMinor) {
      const debtMinor = totalMinor - paidMinor;
      await client.query(
        `UPDATE customers
         SET balance_minor = balance_minor + $1, updated_at = now()
         WHERE id = $2 AND business_id = $3`,
        [debtMinor, input.customerId, auth.businessId],
      );
    }

    await client.query('COMMIT');

    response.status(201).json({
      sale: {
        id: saleId,
        receiptNumber,
        subtotalMinor: calculatedSubtotalMinor,
        discountMinor,
        taxMinor,
        totalMinor,
        paidMinor,
        changeMinor,
        items: computedItems.map((computedItem) => {
          const { unitCostMinor, ...item } = computedItem;
          void unitCostMinor;
          return item;
        }),
        payments: input.payments,
      },
    });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

async function reverseSale(
  targetStatus: 'voided' | 'refunded',
  request: { params: { id: string }; body: unknown },
  response: { locals: { auth?: ReturnType<typeof authContext> }; json: (body: unknown) => void },
  next: (error?: unknown) => void,
) {
  let client;
  try {
    const auth = authContext(response);
    if (!['owner', 'manager'].includes(auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', `Only admins (owners or managers) can approve ${targetStatus === 'voided' ? 'voids' : 'refunds'}.`);
    }

    const input = reverseSaleSchema.parse(request.body ?? {});
    const saleId = z.string().uuid().parse(request.params.id);
    client = await pool.connect();

    await client.query('BEGIN');

    const saleRes = await client.query<{
      id: string;
      receipt_number: string;
      status: string;
      total_minor: string;
    }>(
      `SELECT id, receipt_number, status, total_minor
       FROM sales
       WHERE id = $1 AND business_id = $2 AND shop_id = $3 AND deleted_at IS NULL
       FOR UPDATE`,
      [saleId, auth.businessId, auth.shopId],
    );

    const sale = saleRes.rows[0];
    if (!sale) throw new HttpError(404, 'SALE_NOT_FOUND', 'Sale not found.');
    if (sale.status !== 'completed') {
      throw new HttpError(400, 'INVALID_SALE_STATUS', `Only completed sales can be ${targetStatus}.`);
    }

    const updatedRes = await client.query(
      `UPDATE sales
       SET status = $1, updated_at = now()
       WHERE id = $2 AND business_id = $3 AND shop_id = $4
       RETURNING id, receipt_number AS "receiptNumber", status, total_minor AS "totalMinor"`,
      [targetStatus, sale.id, auth.businessId, auth.shopId],
    );

    const itemsRes = await client.query<{
      product_id: string;
      variant_id: string | null;
      quantity: string;
      unit_cost_minor: string;
      track_stock: boolean;
    }>(
      `SELECT si.product_id, si.variant_id, si.quantity, si.unit_cost_minor, p.track_stock
       FROM sale_items si
       JOIN products p ON p.id = si.product_id
       WHERE si.sale_id = $1 AND si.business_id = $2`,
      [sale.id, auth.businessId],
    );

    for (const item of itemsRes.rows) {
      if (!item.track_stock) continue;
      const qty = Number(item.quantity);
      const stockUpdate = await client.query(
        `UPDATE stock_levels
         SET quantity = quantity + $1, updated_at = now()
         WHERE shop_id = $2 AND product_id = $3 AND (variant_id = $4 OR (variant_id IS NULL AND $4 IS NULL))`,
        [qty, auth.shopId, item.product_id, item.variant_id],
      );
      if (!stockUpdate.rowCount) {
        await client.query(
          `INSERT INTO stock_levels(shop_id, product_id, variant_id, business_id, quantity)
           VALUES($1, $2, $3, $4, $5)`,
          [auth.shopId, item.product_id, item.variant_id, auth.businessId, qty],
        );
      }

      await client.query(
        `INSERT INTO stock_movements(
           business_id, shop_id, product_id, variant_id,
           type, quantity_change, unit_cost_minor, reason,
           reference_type, reference_id, created_by_user_id
         ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          auth.businessId,
          auth.shopId,
          item.product_id,
          item.variant_id,
          'return',
          qty,
          Number(item.unit_cost_minor),
          input.reason ? `${targetStatus.toUpperCase()} ${sale.receipt_number}: ${input.reason}` : `${targetStatus.toUpperCase()} ${sale.receipt_number}`,
          targetStatus === 'voided' ? 'void' : 'refund',
          sale.id,
          auth.userId,
        ],
      );
    }

    await client.query(
      `INSERT INTO audit_logs(business_id, shop_id, user_id, action, entity_type, entity_id, old_value, new_value)
       VALUES($1, $2, $3, $4, 'sale', $5, $6::jsonb, $7::jsonb)`,
      [
        auth.businessId,
        auth.shopId,
        auth.userId,
        targetStatus === 'voided' ? 'sale.void' : 'sale.refund',
        sale.id,
        JSON.stringify({ status: sale.status, totalMinor: Number(sale.total_minor) }),
        JSON.stringify({ status: targetStatus, reason: input.reason ?? null }),
      ],
    );

    await client.query('COMMIT');
    response.json({ sale: updatedRes.rows[0] });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    next(error);
  } finally {
    client?.release();
  }
}

salesRouter.post('/sales/:id/void', requireRoles('owner', 'manager'), (request, response, next) =>
  reverseSale('voided', { params: { id: String(request.params.id) }, body: request.body }, response, next),
);

salesRouter.post('/sales/:id/refund', requireRoles('owner', 'manager'), (request, response, next) =>
  reverseSale('refunded', { params: { id: String(request.params.id) }, body: request.body }, response, next),
);
