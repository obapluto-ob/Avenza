import 'dotenv/config';

import express from 'express';
import { createHmac, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';

import { pool } from '../db.js';
import mypinioPostbackRouter from '../routes/mypinio-postback.js';

async function main(): Promise<void> {
  const databaseResult = await pool.query(
    'SELECT current_database() AS database'
  );

  const database = databaseResult.rows[0].database;

  if (database !== 'avenza_migration_010_test') {
    throw new Error(
      `SAFETY STOP: Expected avenza_migration_010_test, received ${database}.`
    );
  }

  console.log('Database safety check passed.');

  const secret = process.env.MYPINIO_REDIRECT_SECRET;
  const appId = process.env.MYPINIO_APP_ID;

  if (!secret || !appId) {
    throw new Error(
      'MYPINIO_REDIRECT_SECRET or MYPINIO_APP_ID is missing.'
    );
  }

  const eventId = `http-test-${randomUUID()}`;

  const payload = {
    eventId,
    event: 'test',
    appId,
    panelistId: 'postback-http-test-user',
    amount: '0',
    currency: 'USD',
    test: true
  };

  const rawBody = Buffer.from(
    JSON.stringify(payload),
    'utf8'
  );

  const signature =
    'v1=' +
    createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');

  const app = express();

  app.use(
    '/api/integrations/mypinio/postback',
    express.raw({
      type: 'application/json',
      limit: '1mb'
    })
  );

  app.use(
    '/api/integrations/mypinio',
    mypinioPostbackRouter
  );

  let server: Server | undefined;

  try {
    server = app.listen(0, '127.0.0.1');

    await new Promise<void>((resolve, reject) => {
      server!.once('listening', resolve);
      server!.once('error', reject);
    });

    const address = server.address();

    if (!address || typeof address === 'string') {
      throw new Error('Unable to determine test server address.');
    }

    const endpoint =
      `http://127.0.0.1:${address.port}` +
      '/api/integrations/mypinio/postback';

    // ---------------------------------------------------
    // TEST 1: INVALID SIGNATURE
    // ---------------------------------------------------

    const invalidResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mypinio-Signature': 'v1=invalid'
      },
      body: rawBody
    });

    if (invalidResponse.status !== 401) {
      throw new Error(
        `Invalid signature: expected 401, received ${invalidResponse.status}.`
      );
    }

    console.log('Invalid signature: expected 401, received 401.');

    // ---------------------------------------------------
    // TEST 2: VALID TEST EVENT
    // ---------------------------------------------------

    const validResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mypinio-Signature': signature
      },
      body: rawBody
    });

    if (validResponse.status !== 200) {
      throw new Error(
        `Valid test event: expected 200, received ${validResponse.status}.`
      );
    }

    console.log('Valid test event: expected 200, received 200.');

    // ---------------------------------------------------
    // TEST 3: DUPLICATE EVENT
    // ---------------------------------------------------

    const duplicateResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mypinio-Signature': signature
      },
      body: rawBody
    });

    if (duplicateResponse.status !== 200) {
      throw new Error(
        `Duplicate event: expected 200, received ${duplicateResponse.status}.`
      );
    }

    console.log('Duplicate event: expected 200, received 200.');

    // ---------------------------------------------------
    // VERIFY DATABASE STATE
    // ---------------------------------------------------

    const storedResult = await pool.query(
      `SELECT
         provider_event_id,
         event_type,
         processing_status
       FROM public.mypinio_postback_events
       WHERE provider_event_id = $1`,
      [eventId]
    );

    if (storedResult.rows.length !== 1) {
      throw new Error(
        'Expected exactly one stored postback event.'
      );
    }

    const storedEvent = storedResult.rows[0];

    if (
      storedEvent.event_type !== 'test' ||
      storedEvent.processing_status !== 'ignored'
    ) {
      throw new Error(
        'Test event was not correctly marked as ignored.'
      );
    }

    console.log('Exactly one event stored.');
    console.log('Test event correctly marked as ignored.');

    console.log('\nALL POSTBACK HTTP TESTS PASSED.');
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    await pool.query(
      `DELETE FROM public.mypinio_postback_events
       WHERE provider_event_id = $1`,
      [eventId]
    ).catch(() => {
      console.error('Test event cleanup failed.');
    });

    await pool.end();
  }
}

main().catch((error) => {
  console.error('POSTBACK HTTP TEST FAILED:', error);
  process.exitCode = 1;
});