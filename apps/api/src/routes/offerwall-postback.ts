import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';

import { pool } from '../db.js';
import { verifyOfferwallSignature } from '../integrations/offerwall/signature.js';
import { verifyOfferwallConversion } from '../integrations/offerwall/client.js';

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

// Offerwall.GG supports macro aliases in the postback URL.
// When a publisher configures {subid}, {reward}, {txid}, {hash} etc.
// the provider sends those exact names instead of the canonical ones.
// Normalize all known aliases to canonical names before validation.
function normalizeAliases(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };

  // userId aliases
  if (!out.userId) out.userId = out.subId ?? out.subid ?? out.user_id;

  // transactionId aliases
  if (!out.transactionId) {
    out.transactionId = out.transId ?? out.trans_id ?? out.txid ?? out.txId;
  }

  // currencyAmount aliases
  if (!out.currencyAmount) {
    out.currencyAmount = out.reward ?? out.amount ?? out.points;
  }

  // signature aliases
  if (!out.signature) out.signature = out.sig ?? out.hash;

  // offerId aliases
  if (!out.offerId) out.offerId = out.offer_id;

  return out;
}

const postbackSchema = z.object({
  userId: z.string().min(1).max(200),
  transactionId: z.string().min(1).max(200),
  // offerId and offerName may be absent in alias-only postback URLs
  offerId: z.string().max(200).optional().default(''),
  offerName: z.string().max(500).optional().default(''),
  goalId: z.string().max(200).optional().default(''),
  currencyAmount: z.string().regex(/^-?\d+(\.\d+)?$/).max(40),
  currencyName: z.string().max(50).optional().default(''),
  // payoutUsd may be absent in minimal alias postback URLs
  payoutUsd: z.string().regex(/^-?\d+(\.\d+)?$/).max(40).optional().default('0'),
  status: z.enum(['credited', 'reversed']).optional().default('credited'),
  test: z.string().optional().default('0'),
  // timestamp may be absent in minimal alias postback URLs
  timestamp: z.string().regex(/^\d+$/).max(20).optional().default('0'),
  // Accept both 64-char HMAC-SHA256 and 32-char MD5 (legacy alias {hash})
  signature: z.string().regex(/^[a-f0-9]{32,64}$/i)
});

type PostbackData = z.infer<typeof postbackSchema>;

// =========================================================
// HELPERS
// =========================================================

function extractParams(req: Request): Record<string, unknown> {
  // Support both GET query params and POST form-urlencoded.
  const raw = req.method === 'GET' ? req.query : req.body;
  return normalizeAliases(raw as Record<string, unknown>);
}

function sendError(res: Response, status: number, message: string): void {
  res.status(status).json({ success: false, message });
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

  // Already handled — never process twice.
  if (event.processing_status !== 'pending') {
    return;
  }

  // Test events are recorded but never credited.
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
      'Offerwall userId does not map to an Avenza user.'
    );
  }

  // -------------------------------------------------------
  // VERIFY CONVERSION VIA AUTHENTICATED API
  // -------------------------------------------------------

  const verification = await verifyOfferwallConversion(
    event.provider_transaction_id
  );

  if (verification.error || !verification.data) {
    // Transient — keep pending so a retry can re-verify.
    throw new Error(
      `Offerwall conversion verification failed: ${verification.error ?? 'no data'}`
    );
  }

  const verified = verification.data;

  // The verified status must match what the callback reported.
  if (verified.status !== event.status) {
    throw new PermanentPostbackError(
      'Verified conversion status does not match the postback status.'
    );
  }

  // Record verification result on the event.
  await client.query(
    `UPDATE public.offerwall_postback_events
     SET verified_at = NOW(),
         verified_currency_amount = $2,
         verified_payout_usd = $3,
         verified_status = $4
     WHERE id = $1`,
    [
      eventId,
      verified.currencyAmount,
      verified.payoutUsd,
      verified.status
    ]
  );

  // -------------------------------------------------------
  // CREDITED EVENT
  // -------------------------------------------------------

  if (event.status === 'credited') {
    // Create the reward claim (idempotent via UNIQUE on provider_transaction_id).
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
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'approved', $10::jsonb)
       ON CONFLICT (provider_transaction_id) DO NOTHING
       RETURNING id`,
      [
        event.user_id,
        eventId,
        event.provider_transaction_id,
        event.offer_id,
        event.offer_name,
        event.goal_id,
        verified.currencyAmount,
        event.currency_name,
        verified.payoutUsd,
        JSON.stringify({ source: 'offerwall_postback' })
      ]
    );

    let claimId: string;

    if (claimResult.rows.length > 0) {
      claimId = claimResult.rows[0].id;
    } else {
      // Claim already exists — retrieve it.
      const existing = await client.query(
        `SELECT id
         FROM public.offerwall_reward_claims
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

    // Mark provider as reversed.
    await client.query(
      `UPDATE public.offerwall_reward_claims
       SET provider_status = 'reversed',
           updated_at = NOW()
       WHERE id = $1`,
      [claim.id]
    );

    // If already credited, insert a compensating reversal entry.
    if (claim.wallet_status === 'credited') {
      await client.query(
        `INSERT INTO public.wallet_transactions (
           user_id,
           offerwall_reward_claim_id,
           transaction_type,
           amount,
           unit,
           idempotency_key,
           description,
           metadata
         )
         VALUES ($1, $2, 'offerwall_reversal', $3, $4, $5, $6, $7::jsonb)`,
        [
          claim.user_id,
          claim.id,
          claim.currency_amount,
          claim.currency_name,
          `offerwall:reversal:${event.provider_transaction_id}`,
          'Offerwall reward reversal',
          JSON.stringify({ providerTransactionId: event.provider_transaction_id })
        ]
      );

      await client.query(
        `UPDATE public.offerwall_reward_claims
         SET wallet_status = 'reversed',
             reversed_at = NOW(),
             updated_at = NOW()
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
// POSTBACK HANDLER (shared by GET and POST)
// =========================================================

async function handlePostback(
  req: Request,
  res: Response
): Promise<void> {
  const raw = extractParams(req);
  const parsed = postbackSchema.safeParse(raw);

  if (!parsed.success) {
    console.error(
      'Offerwall postback validation failed:',
      parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(', ')
    );
    sendError(res, 400, 'Invalid postback parameters.');
    return;
  }

  const data: PostbackData = parsed.data;

  // -------------------------------------------------------
  // VERIFY APP ID
  // -------------------------------------------------------

  if (!process.env.OFFERWALL_APP_ID) {
    sendError(res, 503, 'Offerwall integration is not configured.');
    return;
  }

  // -------------------------------------------------------
  // VERIFY SIGNATURE
  // -------------------------------------------------------

  if (!verifyOfferwallSignature(data)) {
    sendError(res, 401, 'Postback signature verification failed.');
    return;
  }

  const isTest = data.test === '1';

  // -------------------------------------------------------
  // RESOLVE AVENZA USER FROM STABLE PROVIDER ID
  // -------------------------------------------------------

  const userResult = await pool.query(
    `SELECT id
     FROM public.users
     WHERE offerwall_provider_id = $1
     LIMIT 1`,
    [data.userId]
  );

  const resolvedUserId: string | null =
    userResult.rows.length > 0 ? userResult.rows[0].id : null;

  // -------------------------------------------------------
  // STORE SIGNATURE-VERIFIED EVENT (durable before processing)
  // -------------------------------------------------------

  let client: PoolClient;

  try {
    client = await pool.connect();
  } catch {
    sendError(res, 503, 'Postback storage is temporarily unavailable.');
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
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending')
       ON CONFLICT (provider_transaction_id) DO NOTHING
       RETURNING id`,
      [
        data.transactionId,
        resolvedUserId,
        data.userId,
        data.offerId,
        data.offerName,
        data.goalId,
        data.currencyAmount,
        data.currencyName,
        data.payoutUsd,
        data.status,
        isTest,
        Number(data.timestamp)
      ]
    );

    await client.query('COMMIT');

    if (insertResult.rows.length === 0) {
      // Duplicate delivery — idempotent acknowledgement.
      res.status(200).send('OK');
      return;
    }

    storedEventId = insertResult.rows[0].id;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }

    console.error(
      'Offerwall postback storage failed:',
      error instanceof Error ? error.message : 'Unknown error.'
    );

    sendError(res, 503, 'Postback could not be stored. Please retry.');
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
    sendError(res, 503, 'Postback processing is temporarily unavailable.');
    return;
  }

  try {
    await processingClient.query('BEGIN');
    await processStoredEvent(processingClient, storedEventId);
    await processingClient.query('COMMIT');

    // Offerwall.GG accepts any 2xx, or a body of "OK" or "1".
    res.status(200).send('OK');
  } catch (error) {
    try { await processingClient.query('ROLLBACK'); } catch { /* ignore */ }

    const message =
      error instanceof Error ? error.message : 'Processing failed.';

    console.error('Offerwall postback processing failed:', message);

    if (error instanceof PermanentPostbackError) {
      try {
        await pool.query(
          `UPDATE public.offerwall_postback_events
           SET processing_status = 'failed',
               processing_error = $2
           WHERE id = $1
             AND processing_status = 'pending'`,
          [storedEventId, message.slice(0, 1000)]
        );

        // Still 200 — event is durably recorded, permanent failure noted.
        res.status(200).send('OK');
      } catch {
        res.status(503).send('RETRY');
      }

      return;
    }

    // Transient failure — tell provider to retry.
    res.status(503).send('RETRY');
  } finally {
    processingClient.release();
  }
}

// =========================================================
// ROUTES
// Offerwall sends GET with query params or POST form-urlencoded.
// =========================================================

router.get('/postback', handlePostback);
router.post('/postback', handlePostback);

export default router;
