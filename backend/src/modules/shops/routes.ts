import { Router } from 'express';
import { pool } from '../../db/pool';
import { authenticate, authContext, requireRoles } from '../../middleware/authenticate';

export const shopsRouter = Router();
shopsRouter.use(authenticate);

shopsRouter.get('/shops', requireRoles('owner', 'manager'), async (_request, response, next) => {
  try {
    const auth = authContext(response);
    const result = await pool.query<{
      id: string;
      name: string;
      address: string | null;
      phone: string | null;
      currencyCode: string;
      taxRateBps: number;
    }>(
      `SELECT s.id, s.name, s.address, s.phone, s.currency_code AS "currencyCode", s.tax_rate_bps AS "taxRateBps"
       FROM shops s
       WHERE s.business_id = $1 AND s.is_active = true AND s.deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM businesses b WHERE b.id = s.business_id AND b.status = 'active' AND b.deleted_at IS NULL)
       ORDER BY s.name`,
      [auth.businessId],
    );
    response.json({ shops: result.rows });
  } catch (error) { next(error); }
});
