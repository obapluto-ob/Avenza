import express from 'express';
import cookieParser from 'cookie-parser';
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';

import { pool } from '../db.js';
import adminRouter from '../routes/admin.js';

async function main() {
  // SAFETY: This test must never run against a real database.
  const database = await pool.query(
    'SELECT current_database() AS name'
  );

  if (database.rows[0]?.name !== 'avenza_admin_route_test') {
    throw new Error(
      'SAFETY STOP: This test only runs against avenza_admin_route_test.'
    );
  }

  console.log('Database safety check passed.');

  const suffix = randomBytes(4).toString('hex');

  const actorToken = randomBytes(32).toString('hex');
  const normalToken = randomBytes(32).toString('hex');

  const hashToken = (token: string) =>
    createHash('sha256').update(token).digest('hex');

  let server: Server | undefined;

  const app = express();

  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/admin', adminRouter);

  let actorId: string;
  let targetAdminId: string;
  let normalUserId: string;

  try {
    // Create administrator.
    const actor = await pool.query(
      `INSERT INTO public.users (
         username, display_name, account_status
       )
       VALUES ($1, $2, 'active')
       RETURNING id`,
      [`route_admin_${suffix}`, 'Temporary Route Administrator']
    );

    actorId = actor.rows[0].id;

    // Create another administrator to test revocation.
    const targetAdmin = await pool.query(
      `INSERT INTO public.users (
         username, display_name, account_status
       )
       VALUES ($1, $2, 'active')
       RETURNING id`,
      [`target_admin_${suffix}`, 'Temporary Target Administrator']
    );

    targetAdminId = targetAdmin.rows[0].id;

    // Create normal user.
    const normal = await pool.query(
      `INSERT INTO public.users (
         username, display_name, account_status
       )
       VALUES ($1, $2, 'active')
       RETURNING id`,
      [`normal_user_${suffix}`, 'Temporary Normal User']
    );

    normalUserId = normal.rows[0].id;

    // Create authenticated sessions.
    await pool.query(
      `INSERT INTO public.user_sessions (
         user_id, session_token_hash, expires_at
       )
       VALUES
         ($1, $2, NOW() + INTERVAL '1 hour'),
         ($3, $4, NOW() + INTERVAL '1 hour')`,
      [
        actorId,
        hashToken(actorToken),
        normalUserId,
        hashToken(normalToken)
      ]
    );

    // Give administrator roles to actor and target.
    await pool.query(
      `INSERT INTO public.user_roles (
         user_id, role_name, granted_by, grant_reason
       )
       VALUES
         ($1, 'admin', $1, $3),
         ($2, 'admin', $1, $3)`,
      [
        actorId,
        targetAdminId,
        'Temporary HTTP route integration test'
      ]
    );

    // Start isolated HTTP server.
    server = app.listen(0, '127.0.0.1');

    await new Promise<void>((resolve, reject) => {
      server!.once('listening', resolve);
      server!.once('error', reject);
    });

    const address = server.address();

    if (!address || typeof address === 'string') {
      throw new Error('Unable to determine test server address.');
    }

    const baseUrl = `http://127.0.0.1:${address.port}/api/admin`;

    async function request(
      label: string,
      path: string,
      expectedStatus: number,
      token?: string,
      method = 'GET',
      body?: unknown
    ) {
      const headers: Record<string, string> = {};

      if (token) {
        headers.Cookie = `avenza_session=${token}`;
      }

      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });

      console.log(
        `${label}: expected ${expectedStatus}, received ${response.status}`
      );

      if (response.status !== expectedStatus) {
        const responseText = await response.text();

        throw new Error(
          `${label} FAILED. Response: ${responseText}`
        );
      }

      return response;
    }

    // 1. No session.
    await request(
      'Unauthenticated administrator listing',
      '/users',
      401
    );

    // 2. Normal user.
    await request(
      'Normal user administrator listing',
      '/users',
      403,
      normalToken
    );

    // 3. Administrator listing.
    const listing = await request(
      'Administrator listing',
      '/users',
      200,
      actorToken
    );

    const listingData = await listing.json();

    if (
      !listingData.success ||
      !Array.isArray(listingData.administrators)
    ) {
      throw new Error('Administrator listing response is invalid.');
    }

    // 4. Grant administrator access.
    await request(
      'Grant administrator access',
      `/users/${normalUserId}/grant`,
      201,
      actorToken,
      'POST',
      { reason: 'Promoted for platform administration.' }
    );

    // 5. Duplicate grant.
    await request(
      'Duplicate administrator grant',
      `/users/${normalUserId}/grant`,
      409,
      actorToken,
      'POST',
      { reason: 'Attempting duplicate promotion.' }
    );

    // 6. Invalid reason.
    await request(
      'Invalid grant reason',
      `/users/${normalUserId}/grant`,
      400,
      actorToken,
      'POST',
      { reason: 'bad' }
    );

    // 7. Revoke another administrator.
    await request(
      'Revoke administrator access',
      `/users/${targetAdminId}/revoke`,
      200,
      actorToken,
      'POST',
      { reason: 'Temporary administrator role removed.' }
    );

    // 8. Prevent self-revocation.
    await request(
      'Prevent self-revocation',
      `/users/${actorId}/revoke`,
      409,
      actorToken,
      'POST',
      { reason: 'Self revocation test.' }
    );

    // 9. Audit history.
    const audit = await request(
      'Administrator audit history',
      '/audit',
      200,
      actorToken
    );

    const auditData = await audit.json();

    if (
      !auditData.success ||
      !Array.isArray(auditData.audit)
    ) {
      throw new Error('Administrator audit response is invalid.');
    }

    if (auditData.audit.length < 2) {
      throw new Error('Expected grant and revoke audit records.');
    }

    // 10. Confirm database state.
    const roles = await pool.query(
      `SELECT user_id, revoked_at
       FROM public.user_roles
       WHERE user_id = ANY($1::uuid[])
         AND role_name = 'admin'`,
      [[actorId, targetAdminId, normalUserId]]
    );

    const grantedNormalUser = roles.rows.some(
      (row) => row.user_id === normalUserId && row.revoked_at === null
    );

    const revokedTargetAdmin = roles.rows.some(
      (row) => row.user_id === targetAdminId && row.revoked_at !== null
    );

    if (!grantedNormalUser || !revokedTargetAdmin) {
      throw new Error('Administrator role database state is incorrect.');
    }

    console.log('\nALL ADMIN ROUTE HTTP TESTS PASSED.');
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

    // This is a disposable test database.
    // Audit records are immutable, so test fixtures are intentionally
    // retained until the test database is reset.

    await pool.end();

    console.log('HTTP test server closed.');
  }
}

main().catch((error) => {
  console.error('Admin route HTTP test failed:', error);
  process.exitCode = 1;
});