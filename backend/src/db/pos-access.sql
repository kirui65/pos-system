-- Apply as the migration owner after migrating the private Supabase schema.
-- Provision the pos_app login separately so its password stays out of source.
BEGIN;
REVOKE ALL ON SCHEMA pos FROM PUBLIC, anon, authenticated;
ALTER ROLE pos_app SET search_path TO pos;
GRANT USAGE ON SCHEMA pos TO pos_app;
GRANT SELECT ON pos.businesses, pos.devices, pos.categories, pos.super_admins TO pos_app;
GRANT SELECT, INSERT, UPDATE ON pos.users TO pos_app;
GRANT SELECT, INSERT ON pos.user_shops, pos.shop_products, pos.audit_logs TO pos_app;
GRANT SELECT, UPDATE ON pos.shops TO pos_app;
GRANT SELECT, INSERT, UPDATE ON pos.sales, pos.customers, pos.products, pos.stock_levels,
  pos.refresh_tokens, pos.shifts TO pos_app;
GRANT SELECT, INSERT ON pos.sale_items, pos.payments, pos.stock_movements TO pos_app;
COMMIT;
