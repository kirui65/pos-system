/* eslint-disable */
exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS sales_business_client_id_idx ON sales(business_id, client_id) WHERE client_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS customers_business_client_id_idx ON customers(business_id, client_id) WHERE client_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS stock_movements_client_id_idx ON stock_movements(business_id, client_id) WHERE client_id IS NOT NULL;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS sales_business_client_id_idx;
    DROP INDEX IF EXISTS customers_business_client_id_idx;
    DROP INDEX IF EXISTS stock_movements_client_id_idx;
  `);
};
