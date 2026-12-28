-- Apply as the migration owner after migrating the private Supabase schema.
-- Provision the pos_app login separately so its password stays out of source.
BEGIN;
REVOKE ALL ON SCHEMA pos FROM PUBLIC, anon, authenticated;
ALTER ROLE pos_app SET search_path TO pos;
GRANT USAGE ON SCHEMA pos TO pos_app;
GRANT SELECT ON pos.businesses, pos.devices, pos.categories TO pos_app;
GRANT SELECT, INSERT ON pos.users, pos.user_shops TO pos_app;
GRANT SELECT, UPDATE ON pos.shops TO pos_app;
GRANT SELECT, INSERT ON pos.sales, pos.sale_items, pos.payments, pos.stock_movements TO pos_app;
GRANT SELECT, INSERT, UPDATE ON pos.customers, pos.products, pos.stock_levels,
  pos.refresh_tokens, pos.shifts TO pos_app;
COMMIT;
