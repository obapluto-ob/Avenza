import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';

import { pool } from '../db.js';
import {
  verifyMyPinioPostbackSignature
} from '../integrations/mypinio/postback-signature.js';

const router = Router();

class PermanentPostbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentPostbackError';
  }
}

// =========================================================
// POSTBACK EVENT VALIDATION
// =========================================================

const eventSchema = z.object({
  eventId: z.string().min(1).max(200),

  event: z.enum([
    'complete',
    'screenout',
    'reversal',
    'reinstatement',
    'test'
  ]),

  appId: z.string().min(1).max(200),
  panelistId: z.string().min(1).max(200),

  entryLinkCode: z.string().max(200).optional().nullable(),
  surveyId: z.string().max(200).optional().nullable(),
  subId1: z.string().max(200).optional().nullable(),
  subId2: z.string().max(200).optional().nullable(),
  subId3: z.string().max(200).optional().nullable(),

  // Preserve the decimal representation.
  amount: z.union([
    z.number().finite().transform(String),
    z.string()
      .max(40)
      .regex(/^-?\d+(\.\d+)?$/)
  ]),

  currency: z.string().length(3),

  occurredAt: z.string()
    .datetime({ offset: true })
    .optional()
    .nullable(),

  sentAt: z.string()
    .datetime({ offset: true })
    .optional()
    .nullable(),

  reason: z.string().max(500).optional().nullable(),
  test: z.boolean().optional()
});

type PostbackEvent = z.infer<typeof eventSchema>;

// =========================================================
// DECIMAL-SAFE MONEY HELPERS
// =========================================================

/**
 * Convert a decimal monetary value into integer millionths.
 *
 * Examples:
 * 1.25       -> 1250000n
 * 0.70       -> 700000n
 * -0.50      -> -500000n
 * 1.1234567  -> 1123457n
 *
 * Values are rounded to six decimal places.
 * Rounding is performed using integer arithmetic.
 */
function decimalToMicros(
  value: string | number
): bigint | null {
  const text = String(value).trim();

  if (text.length === 0 || text.length > 64) {
    return null;
  }

  let input = text;
  let negative = false;

  if (input.startsWith('-')) {
    negative = true;
    input = input.slice(1);
  } else if (input.startsWith('+')) {
    input = input.slice(1);
  }

  if (input.length === 0) {
    return null;
  }

  let exponent = 0;
  const exponentIndex = input.search(/[eE]/);

  if (exponentIndex !== -1) {
    const exponentText = input.slice(exponentIndex + 1);

    if (!/^[+-]?\d+$/.test(exponentText)) {
  return null;
}

exponent = Number(exponentText);

    if (
      !Number.isSafeInteger(exponent) ||
      Math.abs(exponent) > 30
    ) {
      return null;
    }

    input = input.slice(0, exponentIndex);
  }

  const decimalParts = input.split('.');

  if (decimalParts.length > 2) {
    return null;
  }

  const integerPart = decimalParts[0];
  const fractionalPart = decimalParts[1] ?? '';

  if (integerPart.length === 0) {
    return null;
  }

  const isDigits = (part: string): boolean =>
    part.length > 0 &&
    [...part].every((character) => {
      const code = character.charCodeAt(0);
      return code >= 48 && code <= 57;
    });

  if (
    !isDigits(integerPart) ||
    (fractionalPart.length > 0 && !isDigits(fractionalPart))
  ) {
    return null;
  }

  const digits = BigInt(integerPart + fractionalPart);

  const decimalPlaces = fractionalPart.length - exponent;

  let micros: bigint;

  if (decimalPlaces <= 6) {
    micros =
      digits * (10n ** BigInt(6 - decimalPlaces));
  } else {
    const divisor = 10n ** BigInt(decimalPlaces - 6);

    const quotient = digits / divisor;
    const remainder = digits % divisor;

    micros = quotient;

    if (remainder * 2n >= divisor) {
      micros += 1n;
    }
  }

  return negative ? -micros : micros;
}

/**
 * Compare monetary values at six-decimal precision.
 */
function amountsMatch(
  first: string | number,
  second: string | number
): boolean {
  const firstValue = decimalToMicros(first);
  const secondValue = decimalToMicros(second);

  if (
    firstValue === null ||
    secondValue === null
  ) {
    return false;
  }

  return firstValue === secondValue;
}

/**
 * Compare absolute monetary values without floating-point arithmetic.
 */
function absoluteAmountsMatch(
  first: string | number,
  second: string | number
): boolean {
  const firstValue = decimalToMicros(first);
  const secondValue = decimalToMicros(second);

  if (
    firstValue === null ||
    secondValue === null
  ) {
    return false;
  }

  const firstAbsolute =
    firstValue < 0n ? -firstValue : firstValue;

  const secondAbsolute =
    secondValue < 0n ? -secondValue : secondValue;

  return firstAbsolute === secondAbsolute;
}

// =========================================================
// GENERAL HELPERS
// =========================================================

function sendError(
  res: Response,
  status: number,
  message: string
): void {
  res.status(status).json({
    success: false,
    message
  });
}

function timestamps(event: PostbackEvent) {
  return {
    occurredAt: event.occurredAt
      ? new Date(event.occurredAt)
      : null,

    sentAt: event.sentAt
      ? new Date(event.sentAt)
      : null
  };
}

// =========================================================
// STORED EVENT PROCESSOR
// =========================================================

async function processStoredEvent(
  client: PoolClient,
  eventId: string
): Promise<void> {
  const eventResult = await client.query(
    `SELECT *
     FROM public.mypinio_postback_events
     WHERE provider_event_id = $1
     FOR UPDATE`,
    [eventId]
  );

  if (eventResult.rows.length !== 1) {
    throw new Error(
      'Stored postback event was not found.'
    );
  }

  const storedEvent = eventResult.rows[0];

  // Already processed, ignored or permanently rejected.
  // Never execute financial changes twice.
  if (storedEvent.processing_status !== 'pending') {
    return;
  }

  const payload = storedEvent.payload as PostbackEvent;

  // Test events are recorded but never credited.
  if (
    payload.event === 'test' ||
    payload.test === true
  ) {
    await client.query(
      `UPDATE public.mypinio_postback_events
       SET processing_status = 'ignored',
           processing_error = NULL
       WHERE provider_event_id = $1`,
      [eventId]
    );

    return;
  }

  if (!payload.subId1) {
    throw new PermanentPostbackError(
      'Financial event is missing its session tracking ID.'
    );
  }

  // -------------------------------------------------------
  // FIND SURVEY SESSION
  // -------------------------------------------------------

  const sessionResult = await client.query(
    `SELECT *
     FROM public.survey_sessions
     WHERE provider = 'mypinio'
       AND sub_id_1 = $1
     FOR UPDATE`,
    [payload.subId1]
  );

  if (sessionResult.rows.length !== 1) {
    throw new PermanentPostbackError(
      'No matching MyPinio survey session was found.'
    );
  }

  const session = sessionResult.rows[0];

  // -------------------------------------------------------
  // VERIFY SESSION OWNER
  // -------------------------------------------------------

  if (String(session.user_id) !== payload.panelistId) {
    throw new PermanentPostbackError(
      'Postback panelist does not match the survey owner.'
    );
  }

  // -------------------------------------------------------
  // VERIFY SURVEY ID
  // -------------------------------------------------------

  if (
    payload.surveyId &&
    session.provider_survey_id !== payload.surveyId
  ) {
    throw new PermanentPostbackError(
      'Postback survey ID does not match the session.'
    );
  }

  // -------------------------------------------------------
  // VERIFY ENTRY LINK CODE
  // -------------------------------------------------------

  if (
    payload.entryLinkCode &&
    session.entry_link_code &&
    session.entry_link_code !== payload.entryLinkCode
  ) {
    throw new PermanentPostbackError(
      'Postback entry link code does not match the session.'
    );
  }

  // -------------------------------------------------------
  // VALIDATE FINANCIAL SNAPSHOT
  // -------------------------------------------------------

  // PostgreSQL NUMERIC values are preserved as strings.
  // Do not convert these values to JavaScript Number.
  const cpi = String(session.publisher_cpi_usd);
  const reward = String(session.user_reward_amount);
  const rewardUnit = session.reward_unit_name;

  const cpiMicros = decimalToMicros(cpi);
  const rewardMicros = decimalToMicros(reward);

  if (
    cpiMicros === null ||
    cpiMicros <= 0n ||
    rewardMicros === null ||
    rewardMicros <= 0n ||
    typeof rewardUnit !== 'string' ||
    !rewardUnit.trim()
  ) {
    throw new PermanentPostbackError(
      'The survey session has an invalid financial snapshot.'
    );
  }

  // -------------------------------------------------------
  // VERIFY PROVIDER EVENT AMOUNT AGAINST CPI
  // -------------------------------------------------------

  const eventAmountMicros =
    decimalToMicros(payload.amount);

  if (eventAmountMicros === null) {
    throw new PermanentPostbackError(
      'Provider event contains an invalid monetary amount.'
    );
  }

  const expectedAmountMicros =
    payload.event === 'reversal'
      ? -cpiMicros
      : cpiMicros;

  if (
    payload.event !== 'screenout' &&
    eventAmountMicros !== expectedAmountMicros
  ) {
    throw new PermanentPostbackError(
      'Provider event amount does not match the stored CPI.'
    );
  }

  const eventTimes = timestamps(payload);

  let claimId: string | null = null;

  // =========================================================
  // SURVEY COMPLETION
  // =========================================================

  if (payload.event === 'complete') {
    if (
      session.status !== 'started' &&
      session.status !== 'completed'
    ) {
      throw new PermanentPostbackError(
        'This survey session cannot be completed.'
      );
    }

    await client.query(
      `UPDATE public.survey_sessions
       SET status = 'completed',
           completed_at = COALESCE(completed_at, NOW()),
           entry_link_code = COALESCE(entry_link_code, $2),
           updated_at = NOW()
       WHERE id = $1`,
      [
        session.id,
        payload.entryLinkCode ?? null
      ]
    );

    // -------------------------------------------------------
    // CREATE APPROVED REWARD CLAIM
    // -------------------------------------------------------

    const claimResult = await client.query(
      `INSERT INTO public.survey_reward_claims (
         survey_session_id,
         user_id,
         provider,
         publisher_cpi_usd,
         user_reward_amount,
         reward_unit_name,
         provider_status,
         provider_completed_at,
         metadata
       )
       VALUES (
         $1, $2, 'mypinio', $3, $4, $5,
         'approved', COALESCE($6, NOW()), $7::jsonb
       )
       ON CONFLICT (survey_session_id)
       DO NOTHING
       RETURNING id`,
      [
        session.id,
        session.user_id,
        cpi,
        reward,
        rewardUnit,
        eventTimes.occurredAt,
        JSON.stringify({
          source: 'mypinio_postback',
          providerEventId: eventId
        })
      ]
    );

    if (claimResult.rows.length > 0) {
      claimId = claimResult.rows[0].id;
    } else {
      // -----------------------------------------------------
      // VERIFY EXISTING CLAIM
      // -----------------------------------------------------

      const existingClaim = await client.query(
        `SELECT *
         FROM public.survey_reward_claims
         WHERE survey_session_id = $1
         FOR UPDATE`,
        [session.id]
      );

      if (existingClaim.rows.length !== 1) {
        throw new PermanentPostbackError(
          'Existing reward claim could not be retrieved.'
        );
      }

      const claim = existingClaim.rows[0];

      if (
        !amountsMatch(
          claim.publisher_cpi_usd,
          cpi
        ) ||
        !amountsMatch(
          claim.user_reward_amount,
          reward
        ) ||
        claim.reward_unit_name !== rewardUnit ||
        claim.provider_status === 'reversed'
      ) {
        throw new PermanentPostbackError(
          'Existing reward claim conflicts with this completion.'
        );
      }

      claimId = claim.id;
    }
  }

  // =========================================================
  // SURVEY SCREENOUT
  // =========================================================

  if (payload.event === 'screenout') {
    if (session.status !== 'started') {
      throw new PermanentPostbackError(
        'Only a started survey session can be screened out.'
      );
    }

    await client.query(
      `UPDATE public.survey_sessions
       SET status = 'screened_out',
           screenout_reason = $2,
           updated_at = NOW()
       WHERE id = $1`,
      [
        session.id,
        payload.reason ?? null
      ]
    );
  }

  // =========================================================
  // REVERSALS AND REINSTATEMENTS
  // =========================================================

  if (
    payload.event === 'reversal' ||
    payload.event === 'reinstatement'
  ) {
    const claimResult = await client.query(
      `SELECT *
       FROM public.survey_reward_claims
       WHERE survey_session_id = $1
       FOR UPDATE`,
      [session.id]
    );

    if (claimResult.rows.length !== 1) {
      throw new PermanentPostbackError(
        'No reward claim exists for this financial event.'
      );
    }

    const claim = claimResult.rows[0];

    // -------------------------------------------------------
    // VERIFY FINANCIAL EVENT AGAINST CLAIM CPI
    // -------------------------------------------------------

    if (
      !absoluteAmountsMatch(
        payload.amount,
        claim.publisher_cpi_usd
      )
    ) {
      throw new PermanentPostbackError(
        'Financial event amount does not match the reward claim CPI.'
      );
    }

    claimId = claim.id;

    // -------------------------------------------------------
    // REVERSAL
    // -------------------------------------------------------

    if (payload.event === 'reversal') {
      if (claim.provider_status !== 'approved') {
        throw new PermanentPostbackError(
          'Only an approved reward can be reversed.'
        );
      }

      if (
        claim.wallet_status !== 'pending' &&
        claim.wallet_status !== 'credited'
      ) {
        throw new PermanentPostbackError(
          'Reward is not in a reversible wallet state.'
        );
      }

      await client.query(
        `UPDATE public.survey_reward_claims
         SET provider_status = 'reversed',
             updated_at = NOW()
         WHERE id = $1`,
        [claim.id]
      );

      // If already credited, reverse the wallet credit.
      if (claim.wallet_status === 'credited') {
        await client.query(
          `INSERT INTO public.wallet_transactions (
             user_id,
             survey_session_id,
             reward_claim_id,
             transaction_type,
             amount,
             unit,
             idempotency_key,
             description,
             metadata
           )
           VALUES (
             $1, $2, $3, 'reversal',
             $4, $5, $6, $7, $8::jsonb
           )`,
          [
            claim.user_id,
            claim.survey_session_id,
            claim.id,
            claim.user_reward_amount,
            claim.reward_unit_name,
            `mypinio:${eventId}`,
            'MyPinio survey reward reversal',
            JSON.stringify({
              providerEventId: eventId
            })
          ]
        );

        await client.query(
          `UPDATE public.survey_reward_claims
           SET wallet_status = 'reversed',
               reversed_at = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [claim.id]
        );
      }
    }

    // -------------------------------------------------------
    // REINSTATEMENT
    // -------------------------------------------------------

    if (payload.event === 'reinstatement') {
      if (claim.provider_status !== 'reversed') {
        throw new PermanentPostbackError(
          'Only a reversed reward can be reinstated.'
        );
      }

      await client.query(
        `UPDATE public.survey_reward_claims
         SET provider_status = 'approved',
             updated_at = NOW()
         WHERE id = $1`,
        [claim.id]
      );

      if (claim.wallet_status === 'reversed') {
        if (claim.funding_status !== 'confirmed') {
          throw new PermanentPostbackError(
            'Reinstated reward does not have confirmed funding.'
          );
        }

        await client.query(
          `INSERT INTO public.wallet_transactions (
             user_id,
             survey_session_id,
             reward_claim_id,
             transaction_type,
             amount,
             unit,
             idempotency_key,
             description,
             metadata
           )
           VALUES (
             $1, $2, $3, 'survey_reinstatement_credit',
             $4, $5, $6, $7, $8::jsonb
           )`,
          [
            claim.user_id,
            claim.survey_session_id,
            claim.id,
            claim.user_reward_amount,
            claim.reward_unit_name,
            `mypinio:${eventId}`,
            'MyPinio survey reward reinstatement',
            JSON.stringify({
              providerEventId: eventId
            })
          ]
        );

        await client.query(
          `UPDATE public.survey_reward_claims
           SET wallet_status = 'credited',
               credited_at = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [claim.id]
        );
      }
    }
  }

  // =========================================================
  // MARK EVENT PROCESSED
  // =========================================================

  await client.query(
    `UPDATE public.mypinio_postback_events
     SET reward_claim_id = $2,
         processing_status = 'processed',
         processing_error = NULL
     WHERE provider_event_id = $1`,
    [
      eventId,
      claimId
    ]
  );
}

// =========================================================
// MY PINIO POSTBACK ENDPOINT
// =========================================================

router.post('/postback', async (req: Request, res: Response) => {
  // =========================================================
  // VERIFY RAW BODY
  // =========================================================

  if (!Buffer.isBuffer(req.body)) {
    sendError(
      res,
      400,
      'Raw request body is required.'
    );
    return;
  }

  const rawBody = req.body as Buffer;

  if (
    rawBody.length === 0 ||
    rawBody.length > 1024 * 1024
  ) {
    sendError(
      res,
      400,
      'Invalid postback body size.'
    );
    return;
  }

  const signature = req.header('X-Mypinio-Signature');

  if (
    !verifyMyPinioPostbackSignature(
      rawBody,
      signature
    )
  ) {
    sendError(
      res,
      401,
      'Postback signature verification failed.'
    );
    return;
  }

  // =========================================================
  // PARSE JSON
  // =========================================================

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(
      rawBody.toString('utf8')
    );
  } catch {
    sendError(
      res,
      400,
      'Invalid JSON postback.'
    );
    return;
  }

  const parsed = eventSchema.safeParse(parsedJson);

  if (!parsed.success) {
    sendError(
      res,
      400,
      'Invalid postback event data.'
    );
    return;
  }

  const event = parsed.data;

  // =========================================================
  // VERIFY APP ID
  // =========================================================

  if (
    !process.env.MYPINIO_APP_ID ||
    event.appId !== process.env.MYPINIO_APP_ID
  ) {
    sendError(
      res,
      403,
      'Postback app ID does not match.'
    );
    return;
  }

  // =========================================================
  // VERIFY CURRENCY
  // =========================================================

  if (event.currency !== 'USD') {
    sendError(
      res,
      400,
      'Unsupported postback currency.'
    );
    return;
  }

  // =========================================================
  // VERIFY AMOUNT SIGN
  // =========================================================

  const amountMicros = decimalToMicros(event.amount);

  if (amountMicros === null) {
    sendError(
      res,
      400,
      'Invalid postback monetary amount.'
    );
    return;
  }

  if (
    (event.event === 'complete' && amountMicros <= 0n) ||
    (event.event === 'screenout' && amountMicros !== 0n) ||
    (event.event === 'reversal' && amountMicros >= 0n) ||
    (event.event === 'reinstatement' && amountMicros <= 0n) ||
    (event.event === 'test' && amountMicros !== 0n)
  ) {
    sendError(
      res,
      400,
      'Postback amount is invalid for this event type.'
    );
    return;
  }

  // =========================================================
  // STORE SIGNATURE-VERIFIED EVENT
  // =========================================================

  let client: PoolClient;

  try {
    client = await pool.connect();
  } catch {
    sendError(
      res,
      503,
      'Postback storage is temporarily unavailable.'
    );
    return;
  }

  try {
    await client.query('BEGIN');

    const eventTimes = timestamps(event);

    await client.query(
      `INSERT INTO public.mypinio_postback_events (
         provider_event_id,
         event_type,
         app_id,
         panelist_id,
         entry_link_code,
         survey_id,
         sub_id_1,
         sub_id_2,
         sub_id_3,
         amount_usd,
         currency,
         occurred_at,
         sent_at,
         signature_verified_at,
         processing_status,
         raw_body,
         payload
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9,
         $10, $11, $12, $13, NOW(), 'pending', $14, $15::jsonb
       )
       ON CONFLICT (provider_event_id)
       DO NOTHING`,
      [
        event.eventId,
        event.event,
        event.appId,
        event.panelistId,
        event.entryLinkCode ?? null,
        event.surveyId ?? null,
        event.subId1 ?? null,
        event.subId2 ?? null,
        event.subId3 ?? null,
        event.amount,
        event.currency,
        eventTimes.occurredAt,
        eventTimes.sentAt,
        rawBody.toString('utf8'),
        JSON.stringify(event)
      ]
    );

    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      console.error(
        'Unable to roll back MyPinio event storage.'
      );
    }

    console.error(
      'MyPinio postback storage failed:',
      error instanceof Error
        ? error.message
        : 'Unknown storage error.'
    );

    sendError(
      res,
      503,
      'Postback could not be stored. Please retry.'
    );

    return;
  } finally {
    client.release();
  }

  // =========================================================
  // PROCESS STORED EVENT
  // =========================================================

  let processingClient: PoolClient;

  try {
    processingClient = await pool.connect();
  } catch {
    sendError(
      res,
      503,
      'Postback processing is temporarily unavailable.'
    );
    return;
  }

  try {
    await processingClient.query('BEGIN');

    await processStoredEvent(
      processingClient,
      event.eventId
    );

    await processingClient.query('COMMIT');

    res.status(200).json({
      success: true,
      received: true,
      processed: true,
      message: 'Postback event received and processed.'
    });
  } catch (error) {
    try {
      await processingClient.query('ROLLBACK');
    } catch {
      console.error(
        'Unable to roll back MyPinio processing transaction.'
      );
    }

    const message = error instanceof Error
      ? error.message
      : 'Postback processing failed.';

    console.error(
      'MyPinio postback processing failed:',
      message
    );

    // -------------------------------------------------------
    // PERMANENT VALIDATION FAILURE
    // -------------------------------------------------------

    if (error instanceof PermanentPostbackError) {
      try {
        await pool.query(
          `UPDATE public.mypinio_postback_events
           SET processing_status = 'failed',
               processing_error = $2
           WHERE provider_event_id = $1
             AND processing_status = 'pending'`,
          [
            event.eventId,
            message.slice(0, 1000)
          ]
        );

        res.status(200).json({
          success: true,
          received: true,
          processed: false,
          message: 'Event recorded but rejected during validation.'
        });
      } catch {
        console.error(
          'Unable to record permanent MyPinio postback failure.'
        );

        sendError(
          res,
          503,
          'Postback processing failed. Please retry.'
        );
      }

      return;
    }

    // -------------------------------------------------------
    // TEMPORARY OR UNEXPECTED FAILURE
    // -------------------------------------------------------

    // Keep the event pending.
    // A repeated provider delivery can retry processing.

    res.status(503).json({
      success: false,
      received: true,
      processed: false,
      message: 'Temporary processing failure. Please retry.'
    });
  } finally {
    processingClient.release();
  }
});

export default router;
