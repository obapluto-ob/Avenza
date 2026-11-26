import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../db.js';

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);
const migrationsDirectory = path.join(currentDirectory, 'migrations');

const MIGRATION_LOCK = 72420261126;

async function runMigrations() {
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await client.query(
      'SELECT pg_advisory_lock($1)',
      [MIGRATION_LOCK]
    );
    lockAcquired = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const files = (await readdir(migrationsDirectory))
      .filter((file) => file.endsWith('.sql'))
      .sort();

    for (const filename of files) {
      const existing = await client.query(
        'SELECT id FROM public.schema_migrations WHERE filename = $1',
        [filename]
      );

      if (existing.rowCount && existing.rowCount > 0) {
        console.log(`Already applied: ${filename}`);
        continue;
      }

      const sql = await readFile(
        path.join(migrationsDirectory, filename),
        'utf8'
      );

      console.log(`Applying: ${filename}`);

      await client.query('BEGIN');

      try {
        await client.query(sql);

        await client.query(
          'INSERT INTO public.schema_migrations (filename) VALUES ($1)',
          [filename]
        );

        await client.query('COMMIT');
        console.log(`Applied successfully: ${filename}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    console.log('Database migrations completed.');
  } finally {
    if (lockAcquired) {
      await client.query(
        'SELECT pg_advisory_unlock($1)',
        [MIGRATION_LOCK]
      );
    }

    client.release();
    await pool.end();
  }
}

runMigrations().catch((error) => {
  console.error('Migration failed:', error);
  process.exitCode = 1;
});
