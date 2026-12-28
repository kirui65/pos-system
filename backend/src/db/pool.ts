import { Pool } from 'pg';
import { readFileSync } from 'node:fs';
import { databaseSsl, env } from '../config/env';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: databaseSsl ? {
    rejectUnauthorized: true,
    ca: env.DATABASE_CA_FILE ? readFileSync(env.DATABASE_CA_FILE, 'utf8') : undefined,
  } : undefined,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (error) => console.error('Idle database connection failed', error.message));
