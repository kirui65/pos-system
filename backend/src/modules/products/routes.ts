import { randomUUID } from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { authenticate, authContext, requireRoles } from '../../middleware/authenticate';
import { HttpError } from '../../utils/httpError';

const optionalCode = z.string().trim().max(80).nullish().transform((value) => value || null);
const productSchema = z.object({
  name: z.string().trim().min(1).max(160),
  sku: optionalCode,
  barcode: optionalCode,
  categoryId: z.string().uuid().nullable().optional(),
  costPriceMinor: z.number().int().nonnegative().default(0),
  sellingPriceMinor: z.number().int().nonnegative(),
  reorderLevel: z.number().nonnegative().default(0),
  trackStock: z.boolean().default(true),
});

export const productsRouter = Router();
productsRouter.use(authenticate);

productsRouter.get('/products', requireRoles('owner', 'manager', 'cashier'), async (_request, response, next) => {
  try {
    const auth = authContext(response);
    const costColumn = auth.role === 'cashier' ? '' : 'p.cost_price_minor AS "costPriceMinor",';
    const reorderColumn = auth.role === 'cashier' ? '' : 'p.reorder_level AS "reorderLevel",';
    const result = await pool.query(
      `SELECT
         p.id,
         p.name,
         p.sku,
         p.barcode,
         ${costColumn}
         p.selling_price_minor AS "sellingPriceMinor",
         ${reorderColumn}
         p.track_stock AS "trackStock",
         COALESCE(sl.quantity, 0) AS "stockQuantity"
       FROM products p
       LEFT JOIN stock_levels sl ON sl.product_id = p.id AND sl.shop_id = $2
       WHERE p.business_id = $1 AND p.is_active = true AND p.deleted_at IS NULL
         AND EXISTS (
           SELECT 1 FROM shop_products sp
           WHERE sp.shop_id = $2 AND sp.product_id = p.id AND sp.is_available = true
         )
       ORDER BY p.name`,
      [auth.businessId, auth.shopId],
    );
    response.json({ products: result.rows });
  } catch (error) { next(error); }
});

productsRouter.post('/products', requireRoles('owner', 'manager'), async (request, response, next) => {
  try {
    const auth = authContext(response);
    if (!['owner', 'manager'].includes(auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only managers can create products.');
    }
    const input = productSchema.parse(request.body);
    // Save the item, its branch assignment and opening stock as one atomic statement.
    const result = await pool.query(
      `WITH new_product AS (
         INSERT INTO products(id, business_id, category_id, name, sku, barcode, cost_price_minor, selling_price_minor, reorder_level, track_stock)
         VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (business_id, barcode) DO NOTHING
         RETURNING id, business_id, name, sku, barcode, cost_price_minor, selling_price_minor, reorder_level, track_stock
       ), branch AS (
         INSERT INTO shop_products(shop_id, product_id, business_id)
         SELECT $11, id, business_id FROM new_product
         RETURNING shop_id, product_id, business_id
       ), opening_stock AS (
         INSERT INTO stock_levels(shop_id, product_id, business_id, quantity)
         SELECT shop_id, product_id, business_id, 0 FROM branch
       )
       SELECT id, name, sku, barcode, cost_price_minor AS "costPriceMinor", selling_price_minor AS "sellingPriceMinor",
              reorder_level AS "reorderLevel", track_stock AS "trackStock"
       FROM new_product`,
      [
        randomUUID(),
        auth.businessId,
        input.categoryId ?? null,
        input.name,
        input.sku,
        input.barcode,
        input.costPriceMinor,
        input.sellingPriceMinor,
        input.reorderLevel,
        input.trackStock,
        auth.shopId,
      ],
    );
    if (!result.rowCount) {
      throw new HttpError(409, 'DUPLICATE_BARCODE', 'A product with this barcode already exists in this business.');
    }

    response.status(201).json({ product: { ...result.rows[0], stockQuantity: 0 } });
  } catch (error) { next(error); }
});

productsRouter.patch('/products/:id', requireRoles('owner', 'manager'), async (request, response, next) => {
  try {
    const auth = authContext(response);
    if (!['owner', 'manager'].includes(auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only managers can update products.');
    }
    const input = productSchema.partial().parse(request.body);
    const fields = Object.entries({
      name: input.name,
      sku: input.sku,
      barcode: input.barcode,
      category_id: input.categoryId,
      cost_price_minor: input.costPriceMinor,
      selling_price_minor: input.sellingPriceMinor,
      reorder_level: input.reorderLevel,
      track_stock: input.trackStock,
    }).filter(([, value]) => value !== undefined);

    if (!fields.length) throw new HttpError(400, 'VALIDATION_ERROR', 'Provide at least one field to update.');
    const values = fields.map(([, value]) => value);
    const assignments = fields.map(([key], index) => `${key}=$${index + 1}`).join(',');

    const result = await pool.query(
      `UPDATE products
       SET ${assignments}, updated_at = now()
       WHERE id = $${values.length + 1} AND business_id = $${values.length + 2} AND deleted_at IS NULL
       RETURNING id, name, sku, barcode, cost_price_minor AS "costPriceMinor", selling_price_minor AS "sellingPriceMinor", reorder_level AS "reorderLevel", track_stock AS "trackStock"`,
      [...values, request.params.id, auth.businessId],
    );

    if (!result.rowCount) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    response.json({ product: result.rows[0] });
  } catch (error) { next(error); }
});

productsRouter.delete('/products/:id', requireRoles('owner', 'manager'), async (request, response, next) => {
  try {
    const auth = authContext(response);
    if (!['owner', 'manager'].includes(auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Only managers can delete products.');
    }
    const result = await pool.query(
      'UPDATE products SET deleted_at = now() WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL RETURNING id, name',
      [request.params.id, auth.businessId],
    );
    if (!result.rowCount) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    response.json({ message: 'Product successfully removed', id: request.params.id, name: result.rows[0].name });
  } catch (error) { next(error); }
});
