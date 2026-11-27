import express from 'express';
import cookieParser from 'cookie-parser';
import { createHash, randomBytes } from 'node:crypto';

import { pool } from '../db.js';
import requireAdmin from '../middleware/requireAdmin.js';

import type { Server } from 'node:http';

async function main() {
  const database = await pool.query('SELECT current_database() AS name');

  if (database.rows[0]?.name !== 'avenza_migration_test') {
    throw new Error(
      'SAFETY STOP: This test can only run against avenza_migration_test.'
    );
  }

  console.log('Database safety check passed.');

  const suffix = randomBytes(4).toString('hex');

  const normalToken = randomBytes(32).toString('hex');
  const adminToken = randomBytes(32).toString('hex');

  const hashToken = (token: string) =>
    createHash('sha256').update(token).digest('hex');

  let normalUserId: string | undefined;
  let adminUserId: string | undefined;
  let server: Server | undefined;
  const app = express();

  app.use(cookieParser());

  app.get('/admin-check', requireAdmin, (_req, res) => {
    res.status(200).json({ success: true });
  });

  try {
    const normalUser = await pool.query(
      `INSERT INTO public.users (
         username, display_name, account_status
       )
       VALUES ($1, $2, 'active')
       RETURNING id`,
      [`testnormal_${suffix}`, 'Temporary Normal User']
    );

    normalUserId = normalUser.rows[0].id;

    const adminUser = await pool.query(
      `INSERT INTO public.users (
         username, display_name, account_status
       )
       VALUES ($1, $2, 'active')
       RETURNING id`,
      [`testadmin_${suffix}`, 'Temporary Administrator']
    );

    adminUserId = adminUser.rows[0].id;

    await pool.query(
      `INSERT INTO public.user_sessions (
         user_id, session_token_hash, expires_at
       )
       VALUES
         ($1, $2, NOW() + INTERVAL '1 hour'),
         ($3, $4, NOW() + INTERVAL '1 hour')`,
      [
        normalUserId,
        hashToken(normalToken),
        adminUserId,
        hashToken(adminToken)
      ]
    );

    await pool.query(
      `INSERT INTO public.user_roles (
         user_id, role_name, granted_by, grant_reason
       )
       VALUES ($1, 'admin', $1, $2)`,
      [adminUserId, 'Temporary HTTP authorization test']
    );

    server = app.listen(0, '127.0.0.1');

    await new Promise<void>((resolve, reject) => {
      server!.once('listening', resolve);
      server!.once('error', reject);
    });

    const address = server.address();

    if (!address || typeof address === 'string') {
      throw new Error('Unable to determine test server address.');
    }

    const endpoint = `http://127.0.0.1:${address.port}/admin-check`;

    async function check(
      label: string,
      expectedStatus: number,
      token?: string
    ) {
      const headers: Record<string, string> = {};

      if (token) {
        headers.Cookie = `avenza_session=${token}`;
      }

      const response = await fetch(endpoint, { headers });

      console.log(
        `${label}: expected ${expectedStatus}, received ${response.status}`
      );

      if (response.status !== expectedStatus) {
        throw new Error(`${label} FAILED`);
      }
    }

    await check('No session cookie', 401);

    await check('Normal authenticated user', 403, normalToken);

    await check('Active administrator', 200, adminToken);

    await pool.query(
      `UPDATE public.user_roles
       SET revoked_at = NOW(),
           revoked_by = $2
       WHERE user_id = $1
         AND role_name = 'admin'
         AND revoked_at IS NULL`,
      [adminUserId, normalUserId]
    );

    await check('Revoked administrator', 403, adminToken);

    console.log('\nALL FOUR HTTP AUTHORIZATION TESTS PASSED.');
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) => {
    server!.close((error?: Error) => {
  if (error) {
    reject(error);
  } else {
    resolve();
  }
});
      });
    }

    const userIds = [normalUserId, adminUserId].filter(Boolean);

    if (userIds.length > 0) {
      await pool.query(
        `DELETE FROM public.user_roles
         WHERE user_id = ANY($1::uuid[])`,
        [userIds]
      );

      await pool.query(
        `DELETE FROM public.user_sessions
         WHERE user_id = ANY($1::uuid[])`,
        [userIds]
      );

      await pool.query(
        `DELETE FROM public.users
         WHERE id = ANY($1::uuid[])`,
        [userIds]
      );
    }

    await pool.end();

    console.log('Temporary test records cleaned up.');
  }
}

main().catch((error) => {
  console.error('HTTP authorization test failed:', error);
  process.exitCode = 1;
});