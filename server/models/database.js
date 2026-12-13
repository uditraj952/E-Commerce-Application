import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { mkdir, readFile } from 'node:fs/promises';
import { production } from '../config.js';

const url = process.env.DATABASE_URL;
if (production && !url) throw new Error('DATABASE_URL is required in production');
const directory = process.env.PGLITE_PATH || '.data/postgres';
if (!url && directory !== 'memory://') await mkdir(directory, { recursive: true });
export const db = url ? new pg.Pool({ connectionString: url }) : new PGlite(directory);

export async function transaction(work) {
  if (!url) return db.transaction(work);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function migrate() {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await transaction(async client => {
    if (url) await client.query('SELECT pg_advisory_xact_lock(220036)');
    if (url) await client.query(schema);
    else await client.exec(schema);
    const { rows: [constraint] } = await client.query(`SELECT pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE conrelid='orders'::regclass AND conname='orders_payment_method_check'`);
    if (!constraint?.definition.includes('razorpay')) {
      const update = `ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
        ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check CHECK (payment_method IN ('cod','stripe','razorpay'));`;
      if (url) await client.query(update);
      else await client.exec(update);
    }
  });
}
