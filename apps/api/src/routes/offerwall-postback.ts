import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';

import { pool } from '../db.js';
import { verifyOfferwallSignature } from '../integrations/offerwall/signature.js';

const router = Router();

// =========================================================
// PERMANENT VS TRANSIENT ERRORS
// =========================================================

class PermanentPostbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentPostbackError';
  }
}

// =========================================================
// INPUT VALIDATION
// =========================================================
//
// Actual Offerwall postback parameters (from live dashboard test):
//   subId        — our user identifier
//   transId      — provider transaction id
//   offer_name   — offer name
//   offer_type   — offer type
//   reward       — currency amount (decimal string, e.g. "10.00")
//   reward_name  — currency name (e.g. "Points")
//   reward_value — integer points value
//   payout       — USD payout (e.g. "0.100000")
//   userIp       — user IP
//   country      — ISO country code
//   status       — "1" = credited, "0" = reversed
//   debug        — "1" on test callbacks
//   signature    — MD5(subId + transId + reward + secretKey)
//   signature2   — HMAC-SHA256(subId + transId + reward, secretKey)

const postbackSchema = z.object({
  subId:       z.string().min(1).max(200),
  transId:     z.string().min(1).max(200),
  reward:      z.string().regex(/^-?\d+(\.\d+)?$/).max(40),
  signature:   z.string().regex(/^[a-f0-9]{32}$/i),
  signature2:  z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  offer_name:  z.string().max(500).optional().default(''),
  offer_type:  z.string().max(100).optional().default(''),
  reward_name: z.string().max(50).optional().default(''),
  reward_value:z.string().optional().default('0'),
  payout:      z.string().regex(/^-?\d+(\.\d+)?$/).max(40).optional().default('0'),
  userIp:      z.string().max(45).optional().default(''),
  country:     z.string().max(10).optional().default(''),
  status:      z.string().optional().default('1'),
  debug:       z.string().optional().default('0'),
});

type PostbackData = z.infer<typeof postbackSchema>;

// =========================================================
// HELPERS
// =========================================================

function extractParams(req: Request): Record<string, unknown> {
  return req.method === 'GET' ? req.query : req.body;
}

// =========================================================
// CORE PROCESSOR
// =========================================================

async function processStoredEvent(
  client: PoolClient,
  eventId: string
): Promise<void> {
  const eventResult = await client.query(
    `SELECT *
     FROM public.offerwall_postback_events
     WHERE id = $1
     FOR UPDATE`,
    [eventId]
  );

  if (eventResult.rows.length !== 1) {
    throw new Error('Stored Offerwall event not found.');
  }

  const event = eventResult.rows[0];

  if (event.processing_status !== 'pending') {
    return;
  }

  // Test/debug events are recorded but never credited.
  if (event.is_test) {
    await client.query(
      `UPDATE public.offerwall_postback_events
       SET processing_status = 'ignored',
           processing_error = NULL
       WHERE id = $1`,
      [eventId]
    );
    return;
  }

  // Resolve the Avenza user from the stable provider ID.
  if (!event.user_id) {
    throw new PermanentPostbackError(
      'Offerwall subId does not map to an Avenza user.'
    );
  }

  // -------------------------------------------------------
  // CREDITED EVENT
  // -------------------------------------------------------

  if (event.status === 'credited') {
    const claimResult = await client.query(
      `INSERT INTO public.offerwall_reward_claims (
         user_id,
         postback_event_id,
         provider_transaction_id,
         offer_id,
         offer_name,
         goal_id,
         currency_amount,
         currency_name,
         verified_payout_usd,
         provider_status,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, '', $6, $7, $8, 'approved', $9::jsonb)
       ON CONFLICT (provider_transaction_id) DO NOTHING
       RETURNING id`,
      [
        event.user_id,
        eventId,
        event.provider_transaction_id,
        event.offer_id,
        event.offer_name,
        event.currency_amount,
        event.currency_name,
        event.payout_usd,
        JSON.stringify({ source: 'offerwall_postback' })
      ]
    );

    let claimId: string;

    if (claimResult.rows.length > 0) {
      claimId = claimResult.rows[0].id;
    } else {
      const existing = await client.query(
        `SELECT id FROM public.offerwall_reward_claims
         WHERE provider_transaction_id = $1`,
        [event.provider_transaction_id]
      );
      if (existing.rows.length !== 1) {
        throw new PermanentPostbackError(
          'Existing Offerwall reward claim could not be retrieved.'
        );
      }
      claimId = existing.rows[0].id;
    }

    await client.query(
      `UPDATE public.offerwall_postback_events
       SET reward_claim_id = $2,
           processing_status = 'processed',
           processing_error = NULL
       WHERE id = $1`,
      [eventId, claimId]
    );
    return;
  }

  // -------------------------------------------------------
  // REVERSED EVENT
  // -------------------------------------------------------

  if (event.status === 'reversed') {
    const claimResult = await client.query(
      `SELECT *
       FROM public.offerwall_reward_claims
       WHERE provider_transaction_id = $1
       FOR UPDATE`,
      [event.provider_transaction_id]
    );

    if (claimResult.rows.length !== 1) {
      throw new PermanentPostbackError(
        'No Offerwall reward claim exists for this reversal.'
      );
    }

    const claim = claimResult.rows[0];

    if (claim.provider_status !== 'approved') {
      throw new PermanentPostbackError(
        'Only an approved Offerwall reward can be reversed.'
      );
    }

    await client.query(
      `UPDATE public.offerwall_reward_claims
       SET provider_status = 'reversed', updated_at = NOW()
       WHERE id = $1`,
      [claim.id]
    );

    if (claim.wallet_status === 'credited') {
      await client.query(
        `INSERT INTO public.wallet_transactions (
           user_id, offerwall_reward_claim_id, transaction_type,
           amount, unit, idempotency_key, description, metadata
         )
         VALUES ($1, $2, 'offerwall_reversal', $3, $4, $5, $6, $7::jsonb)`,
        [
          claim.user_id, claim.id, claim.currency_amount, claim.currency_name,
          `offerwall:reversal:${event.provider_transaction_id}`,
          'Offerwall reward reversal',
          JSON.stringify({ providerTransactionId: event.provider_transaction_id })
        ]
      );

      await client.query(
        `UPDATE public.offerwall_reward_claims
         SET wallet_status = 'reversed', reversed_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [claim.id]
      );
    }

    await client.query(
      `UPDATE public.offerwall_postback_events
       SET reward_claim_id = $2,
           processing_status = 'processed',
           processing_error = NULL
       WHERE id = $1`,
      [eventId, claim.id]
    );
  }
}

// =========================================================
// POSTBACK HANDLER
// =========================================================

async function handlePostback(req: Request, res: Response): Promise<void> {
  const raw = req.method === 'GET' ? req.query : req.body;
  const parsed = postbackSchema.safeParse(raw);

  if (!parsed.success) {
    console.error(
      'Offerwall postback validation failed:',
      parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(', ')
    );
    res.status(400).send('INVALID');
    return;
  }

  const data: PostbackData = parsed.data;

  if (!process.env.OFFERWALL_SECRET_KEY) {
    res.status(503).send('RETRY');
    return;
  }

  // Verify signature — HMAC-SHA256 (signature2) preferred, MD5 (signature) fallback.
  if (!verifyOfferwallSignature({
    subId:      data.subId,
    transId:    data.transId,
    reward:     data.reward,
    signature:  data.signature,
    signature2: data.signature2,
  })) {
    res.status(403).send('FORBIDDEN');
    return;
  }

  // status=1 → credited, status=2 → chargeback/reversed
  const isTest    = data.debug === '1';
  const status    = data.status === '2' ? 'reversed' : 'credited';

  // Resolve Avenza user from stable provider ID.
  const userResult = await pool.query(
    `SELECT id FROM public.users WHERE offerwall_provider_id = $1 LIMIT 1`,
    [data.subId]
  );
  const resolvedUserId: string | null =
    userResult.rows.length > 0 ? userResult.rows[0].id : null;

  // -------------------------------------------------------
  // STORE EVENT DURABLY BEFORE PROCESSING
  // -------------------------------------------------------

  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch {
    res.status(503).send('RETRY');
    return;
  }

  let storedEventId: string;

  try {
    await client.query('BEGIN');

    const insertResult = await client.query(
      `INSERT INTO public.offerwall_postback_events (
         provider_transaction_id,
         user_id,
         provider_user_id,
         offer_id,
         offer_name,
         goal_id,
         currency_amount,
         currency_name,
         payout_usd,
         status,
         is_test,
         provider_timestamp,
         processing_status
       )
       VALUES ($1, $2, $3, $4, $5, '', $6, $7, $8, $9, $10, $11, 'pending')
       ON CONFLICT (provider_transaction_id) DO NOTHING
       RETURNING id`,
      [
        data.transId,
        resolvedUserId,
        data.subId,
        data.offer_type,
        data.offer_name,
        data.reward,
        data.reward_name,
        data.payout,
        status,
        isTest,
        Math.floor(Date.now() / 1000)
      ]
    );

    await client.query('COMMIT');

    if (insertResult.rows.length === 0) {
      // Duplicate — already stored.
      res.status(200).send('OK');
      return;
    }

    storedEventId = insertResult.rows[0].id;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error(
      'Offerwall postback storage failed:',
      error instanceof Error ? error.message : 'Unknown'
    );
    res.status(503).send('RETRY');
    return;
  } finally {
    client.release();
  }

  // -------------------------------------------------------
  // PROCESS STORED EVENT
  // -------------------------------------------------------

  let processingClient: PoolClient;
  try {
    processingClient = await pool.connect();
  } catch {
    res.status(503).send('RETRY');
    return;
  }

  try {
    await processingClient.query('BEGIN');
    await processStoredEvent(processingClient, storedEventId);
    await processingClient.query('COMMIT');

    res.status(200).send('OK');
  } catch (error) {
    try { await processingClient.query('ROLLBACK'); } catch { /* ignore */ }

    const message = error instanceof Error ? error.message : 'Processing failed.';
    console.error('Offerwall postback processing failed:', message);

    if (error instanceof PermanentPostbackError) {
      try {
        await pool.query(
          `UPDATE public.offerwall_postback_events
           SET processing_status = 'failed', processing_error = $2
           WHERE id = $1 AND processing_status = 'pending'`,
          [storedEventId, message.slice(0, 1000)]
        );
        // Still 200 — event is durably recorded.
        res.status(200).send('OK');
      } catch {
        res.status(503).send('RETRY');
      }
      return;
    }

    res.status(503).send('RETRY');
  } finally {
    processingClient.release();
  }
}

// =========================================================
// ROUTES
// =========================================================

router.get('/postback', handlePostback);
router.post('/postback', handlePostback);

export default router;
