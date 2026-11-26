import { Pool } from 'pg';

export const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error.message);
});

export async function testDatabaseConnection(): Promise<void> {
  const result = await pool.query(
    'SELECT current_database() AS database, current_user AS username'
  );

  console.log(
    `PostgreSQL connected: ${result.rows[0].database} as ${result.rows[0].username}`
  );
}
