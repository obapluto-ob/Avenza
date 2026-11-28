import 'dotenv/config';

import express from 'express';
import {
  createHmac,
  randomUUID
} from 'node:crypto';
import type { Server } from 'node:http';

import { pool } from '../db.js';
import mypinioPostbackRouter from '../routes/mypinio-postback.js';

const EXPECTED_DATABASE = 'avenza_postback_http_run';

const CPI = '1.00';
const USER_REWARD = '70';
const REWARD_UNIT = 'POINTS';

function assert(
  condition: boolean,
  message: string
): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function main(): Promise<void> {
  let server: Server | undefined;

  const runId = randomUUID();

  const subId1 = `avenza-http-${runId}`;
  const surveyId = `survey-${runId}`;
  const entryLinkCode = `entry-${runId}`;

  const eventIds = {
    complete: `avenza-complete-${runId}`,
    reversal: `avenza-reversal-${runId}`,
    reinstatement: `avenza-reinstate-${runId}`
  };

  const secret = process.env.MYPINIO_REDIRECT_SECRET;
  const appId = process.env.MYPINIO_APP_ID;

  try {
    // =====================================================
    // 1. DATABASE SAFETY CHECK
    // =====================================================

    const databaseResult = await pool.query(
      'SELECT current_database() AS database'
    );

    const database = databaseResult.rows[0].database;

    assert(
      database === EXPECTED_DATABASE,
      `SAFETY STOP: Expected ${EXPECTED_DATABASE}, received ${database}.`
    );

    console.log('Database safety check passed.');

    assert(
      Boolean(secret && appId),
      'MyPinio signing secret or App ID is missing.'
    );

    // =====================================================
    // 2. CREATE TEST USER
    // =====================================================

    const userResult = await pool.query(
      `INSERT INTO public.users (
         username,
         display_name,
         account_status
       )
       VALUES ($1, $2, 'active')
       RETURNING id`,
      [
        `ph_${runId.replace(/-/g, '').slice(0, 16)}`,
        'MyPinio HTTP Lifecycle Test'
      ]
    );

    const userId = String(userResult.rows[0].id);

    console.log('Temporary test user created.');

    // =====================================================
    // 3. CREATE STARTED SURVEY SESSION
    // =====================================================

    const sessionResult = await pool.query(
      `INSERT INTO public.survey_sessions (
         user_id,
         provider,
         provider_survey_id,
         sub_id_1,
         status,
         publisher_cpi_usd,
         user_reward_amount,
         reward_unit_name
       )
       VALUES (
         $1,
         'mypinio',
         $2,
         $3,
         'started',
         $4,
         $5,
         $6
       )
       RETURNING id`,
      [
        userId,
        surveyId,
        subId1,
        CPI,
        USER_REWARD,
        REWARD_UNIT
      ]
    );

    const sessionId = String(sessionResult.rows[0].id);

    console.log('Started survey session created.');
    console.log('Test financial snapshot: $1.00 CPI / 70 POINTS.');

    // =====================================================
    // 4. START LOCAL HTTP SERVER
    // =====================================================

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

    server = app.listen(0, '127.0.0.1');

    await new Promise<void>((resolve, reject) => {
      server!.once('listening', resolve);
      server!.once('error', reject);
    });

    const address = server.address();

    assert(
      address !== null && typeof address !== 'string',
      'Unable to determine HTTP test server address.'
    );

    const endpoint =
      `http://127.0.0.1:${address.port}` +
      '/api/integrations/mypinio/postback';

    console.log('Local HTTP test server started.');

    // =====================================================
    // 5. SIGNED POSTBACK HELPER
    // =====================================================

    async function sendPostback(
      payload: Record<string, unknown>,
      expectedStatus = 200
    ): Promise<void> {
      const rawBody = Buffer.from(
        JSON.stringify(payload),
        'utf8'
      );

      const signature =
        'v1=' +
        createHmac('sha256', secret!)
          .update(rawBody)
          .digest('hex');

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Mypinio-Signature': signature
        },
        body: rawBody
      });

      const responseBody = await response.json();

      assert(
        response.status === expectedStatus,
        `Expected HTTP ${expectedStatus}, received ${response.status}: ${JSON.stringify(responseBody)}`
      );

      console.log(
        `${String(payload.event).toUpperCase()} postback: HTTP ${response.status}.`
      );
    }

    function financialPayload(
      eventId: string,
      event: 'complete' | 'reversal' | 'reinstatement',
      amount: string
    ) {
      return {
        eventId,
        event,
        appId,
        panelistId: userId,
        entryLinkCode,
        surveyId,
        subId1,
        amount,
        currency: 'USD'
      };
    }

    // =====================================================
    // 6. COMPLETION POSTBACK
    // =====================================================

    const completionPayload = financialPayload(
      eventIds.complete,
      'complete',
      '1.00'
    );

    await sendPostback(completionPayload);

    // -----------------------------------------------------
    // Verify completion
    // -----------------------------------------------------

    let claimResult = await pool.query(
      `SELECT
         id,
         publisher_cpi_usd,
         user_reward_amount,
         reward_unit_name,
         provider_status,
         funding_status,
         wallet_status
       FROM public.survey_reward_claims
       WHERE survey_session_id = $1`,
      [sessionId]
    );

    assert(
      claimResult.rows.length === 1,
      'Completion did not create exactly one reward claim.'
    );

    let claim = claimResult.rows[0];

    const claimId = String(claim.id);

    assert(
      Number(claim.publisher_cpi_usd) === Number(CPI),
      'Stored claim CPI is incorrect.'
    );

    assert(
      Number(claim.user_reward_amount) === Number(USER_REWARD),
      'Stored user reward is incorrect.'
    );

    assert(
      claim.reward_unit_name === REWARD_UNIT,
      'Stored reward unit is incorrect.'
    );

    assert(
      claim.provider_status === 'approved' &&
      claim.funding_status === 'pending' &&
      claim.wallet_status === 'pending',
      'Unexpected claim state immediately after completion.'
    );

    const sessionState = await pool.query(
      `SELECT status, entry_link_code
       FROM public.survey_sessions
       WHERE id = $1`,
      [sessionId]
    );

    assert(
      sessionState.rows[0].status === 'completed',
      'Survey session was not marked completed.'
    );

    assert(
      sessionState.rows[0].entry_link_code === entryLinkCode,
      'Entry link code was not stored correctly.'
    );

    const prematureWallet = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM public.wallet_transactions
       WHERE reward_claim_id = $1`,
      [claimId]
    );

    assert(
      prematureWallet.rows[0].count === 0,
      'Wallet was credited before funding confirmation.'
    );

    console.log('PASS: Completion created one approved pending claim.');
    console.log('PASS: No premature wallet credit.');

    // =====================================================
    // 7. DUPLICATE COMPLETION DELIVERY
    // =====================================================

    await sendPostback(completionPayload);

    claimResult = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM public.survey_reward_claims
       WHERE survey_session_id = $1`,
      [sessionId]
    );

    assert(
      claimResult.rows[0].count === 1,
      'Duplicate completion created another reward claim.'
    );

    console.log('PASS: Duplicate completion did not create another claim.');

    // =====================================================
    // 8. CONFIRM PROVIDER FUNDING
    // =====================================================

    const fundingClient = await pool.connect();

    try {
      await fundingClient.query('BEGIN');

      const reconciliationResult = await fundingClient.query(
        `INSERT INTO public.provider_funding_reconciliations (
           provider,
           external_reference,
           currency,
           total_amount,
           status
         )
         VALUES (
           'mypinio',
           $1,
           'USD',
           1.00,
           'draft'
         )
         RETURNING id`,
        [`http-lifecycle-${runId}`]
      );

      const reconciliationId =
        reconciliationResult.rows[0].id;

      await fundingClient.query(
        `INSERT INTO public.provider_funding_allocations (
           reconciliation_id,
           reward_claim_id,
           allocated_amount_usd
         )
         VALUES ($1, $2, 1.00)`,
        [reconciliationId, claimId]
      );

      await fundingClient.query(
        `UPDATE public.provider_funding_reconciliations
         SET
           status = 'confirmed',
           received_at = NOW(),
           confirmed_at = NOW(),
           confirmed_by = $2
         WHERE id = $1`,
        [reconciliationId, userId]
      );

      await fundingClient.query('COMMIT');
    } catch (error) {
      await fundingClient.query('ROLLBACK');
      throw error;
    } finally {
      fundingClient.release();
    }

    claimResult = await pool.query(
      `SELECT funding_status
       FROM public.survey_reward_claims
       WHERE id = $1`,
      [claimId]
    );

    assert(
      claimResult.rows[0].funding_status === 'confirmed',
      'Provider funding trigger did not confirm the claim.'
    );

    console.log('PASS: Full $1.00 provider funding confirmed.');

        // =====================================================
    // 9. VERIFY AUTOMATIC WALLET CREDIT
    // Migration 012 credits the reward after funding confirmation.
    // =====================================================

    const automaticCredit = await pool.query(
      `SELECT
         transaction_type,
         amount,
         unit
       FROM public.wallet_transactions
       WHERE reward_claim_id = $1`,
      [claimId]
    );

    assert(
      automaticCredit.rows.length === 1,
      `Expected exactly one automatic wallet credit, found ${automaticCredit.rows.length}.`
    );

    assert(
      automaticCredit.rows[0].transaction_type === 'survey_credit' &&
      Number(automaticCredit.rows[0].amount) === Number(USER_REWARD) &&
      automaticCredit.rows[0].unit === REWARD_UNIT,
      'Automatic wallet credit has incorrect transaction details.'
    );

    claimResult = await pool.query(
      `SELECT wallet_status
       FROM public.survey_reward_claims
       WHERE id = $1`,
      [claimId]
    );

    assert(
      claimResult.rows[0].wallet_status === 'credited',
      'Automatic wallet credit did not update the claim status.'
    );

    console.log('PASS: Funding confirmation automatically credited 70 POINTS.');
    console.log('PASS: Exactly one initial wallet credit exists.');

    // =====================================================
    // 10. PROVIDER REVERSAL POSTBACK
    // =====================================================

    const reversalPayload = financialPayload(
      eventIds.reversal,
      'reversal',
      '-1.00'
    );

    await sendPostback(reversalPayload);

    claimResult = await pool.query(
      `SELECT
         provider_status,
         funding_status,
         wallet_status
       FROM public.survey_reward_claims
       WHERE id = $1`,
      [claimId]
    );

    claim = claimResult.rows[0];

    assert(
      claim.provider_status === 'reversed' &&
      claim.funding_status === 'confirmed' &&
      claim.wallet_status === 'reversed',
      'Reversal did not produce the expected claim state.'
    );

    console.log('PASS: Reversal changed provider and wallet states.');

    // -----------------------------------------------------
    // Verify reversal ledger entry
    // -----------------------------------------------------

    let ledgerResult = await pool.query(
      `SELECT transaction_type, amount, unit
       FROM public.wallet_transactions
       WHERE reward_claim_id = $1
       ORDER BY created_at, id`,
      [claimId]
    );

    assert(
      ledgerResult.rows.length === 2,
      'Expected initial credit and one reversal.'
    );

    assert(
      ledgerResult.rows[1].transaction_type === 'reversal',
      'Reversal ledger entry is missing.'
    );

    // =====================================================
    // 11. DUPLICATE REVERSAL DELIVERY
    // =====================================================

    await sendPostback(reversalPayload);

    const duplicateReversalCount = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM public.wallet_transactions
       WHERE reward_claim_id = $1
         AND transaction_type = 'reversal'`,
      [claimId]
    );

    assert(
      duplicateReversalCount.rows[0].count === 1,
      'Duplicate reversal created another wallet entry.'
    );

    console.log('PASS: Duplicate reversal did not debit twice.');

    // =====================================================
    // 12. PROVIDER REINSTATEMENT POSTBACK
    // =====================================================

    const reinstatementPayload = financialPayload(
      eventIds.reinstatement,
      'reinstatement',
      '1.00'
    );

    await sendPostback(reinstatementPayload);

    claimResult = await pool.query(
      `SELECT
         provider_status,
         funding_status,
         wallet_status
       FROM public.survey_reward_claims
       WHERE id = $1`,
      [claimId]
    );

    claim = claimResult.rows[0];

    assert(
      claim.provider_status === 'approved' &&
      claim.funding_status === 'confirmed' &&
      claim.wallet_status === 'credited',
      'Reinstatement did not restore the expected claim state.'
    );

    console.log('PASS: Provider reinstatement restored claim state.');

    // =====================================================
    // 13. DUPLICATE REINSTATEMENT DELIVERY
    // =====================================================

    await sendPostback(reinstatementPayload);

    // =====================================================
    // 14. FINAL WALLET LEDGER VERIFICATION
    // =====================================================

    ledgerResult = await pool.query(
      `SELECT
         transaction_type,
         amount,
         unit
       FROM public.wallet_transactions
       WHERE reward_claim_id = $1
       ORDER BY created_at, id`,
      [claimId]
    );

    assert(
      ledgerResult.rows.length === 3,
      `Expected exactly 3 ledger entries, received ${ledgerResult.rows.length}.`
    );

    const types = ledgerResult.rows.map(
      (row: { transaction_type: string }) =>
        row.transaction_type
    );

    assert(
      types.includes('survey_credit') &&
      types.includes('reversal') &&
      types.includes('survey_reinstatement_credit'),
      'Wallet ledger transaction types are incorrect.'
    );

    for (const row of ledgerResult.rows) {
      assert(
        Number(row.amount) === Number(USER_REWARD),
        'Wallet ledger contains an incorrect reward amount.'
      );

      assert(
        row.unit === REWARD_UNIT,
        'Wallet ledger contains an incorrect reward unit.'
      );
    }

    const eventResult = await pool.query(
      `SELECT
         event_type,
         processing_status,
         COUNT(*)::int AS count
       FROM public.mypinio_postback_events
       WHERE provider_event_id = ANY($1::text[])
       GROUP BY event_type, processing_status`,
      [[
        eventIds.complete,
        eventIds.reversal,
        eventIds.reinstatement
      ]]
    );

    assert(
      eventResult.rows.length === 3 &&
      eventResult.rows.every(
        (row: {
          processing_status: string;
          count: number;
        }) =>
          row.processing_status === 'processed' &&
          row.count === 1
      ),
      'Expected exactly three processed provider events.'
    );

    console.log('PASS: Exactly three signed financial events processed.');
    console.log('PASS: Duplicate deliveries created no extra ledger entries.');
    console.log('PASS: Wallet ledger contains exactly three valid entries.');
    console.log('PASS: Final wallet balance is represented by 70 POINTS credited.');

    console.log('\nALL MY PINIO HTTP LIFECYCLE TESTS PASSED.');

    console.log('\nTest record IDs:');
    console.log(`User: ${userId}`);
    console.log(`Session: ${sessionId}`);
    console.log(`Claim: ${claimId}`);
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    await pool.end();
  }
}

main().catch((error) => {
  console.error('\nMY PINIO HTTP LIFECYCLE TEST FAILED:');
  console.error(error);
  process.exitCode = 1;
});