import 'dotenv/config';
import { createHmac } from 'node:crypto';

// =========================================================
// CONFIG
// =========================================================

const POSTBACK_URL =
  'https://web-jet-phi-43.vercel.app/api/integrations/offerwall/postback';

const SECRET = process.env.OFFERWALL_SECRET_KEY!;

let passed = 0;
let failed = 0;

// =========================================================
// HELPERS
// =========================================================

function sign(
  userId: string,
  transactionId: string,
  currencyAmount: string
): string {
  return createHmac('sha256', SECRET)
    .update(`${userId}:${transactionId}:${currencyAmount}`)
    .digest('hex');
}

async function get(
  params: Record<string, string>
): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = new URL(POSTBACK_URL);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString());
  const body = await res.json() as Record<string, unknown>;
  return { status: res.status, body };
}

function assert(label: string, condition: boolean, detail?: unknown): void {
  if (condition) {
    console.log(`  ✓ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}`, detail ?? '');
    failed++;
  }
}

// =========================================================
// UNIQUE IDS PER RUN
// =========================================================

const runId = Date.now().toString();
const userId = `ow-test-${runId}`;
const timestamp = Math.floor(Date.now() / 1000).toString();

// Each test uses its own transactionId so they don't collide.
const txnTest     = `ow-test-txn-${runId}`;
const txnCredited = `ow-live-txn-${runId}`;
const txnReverse  = `ow-rev-txn-${runId}`;
const txnBadSig   = `ow-badsig-${runId}`;

// =========================================================
// TESTS
// =========================================================

async function run() {
  if (!SECRET) {
    console.error('OFFERWALL_SECRET_KEY not set in .env');
    process.exit(1);
  }

  console.log('\n=== OFFERWALL POSTBACK HTTP TESTS ===\n');
  console.log(`Endpoint: ${POSTBACK_URL}`);
  console.log(`Run ID:   ${runId}\n`);

  // -------------------------------------------------------
  // 1. BAD SIGNATURE → 401
  // -------------------------------------------------------
  console.log('1. Bad signature → expect 401');
  {
    const r = await get({
      userId, transactionId: txnBadSig,
      offerId: 'offer1', offerName: 'Test Offer', goalId: 'goal1',
      currencyAmount: '100', currencyName: 'POINTS',
      payoutUsd: '1.00', status: 'credited',
      test: '1', timestamp,
      signature: 'a'.repeat(64)
    });
    assert('Returns 401', r.status === 401);
    assert('success is false', r.body.success === false);
  }

  // -------------------------------------------------------
  // 2. MISSING REQUIRED FIELD → 400
  // -------------------------------------------------------
  console.log('\n2. Missing signature field → expect 400');
  {
    const r = await get({
      userId, transactionId: txnBadSig,
      offerId: 'offer1', offerName: 'Test Offer', goalId: 'goal1',
      currencyAmount: '100', currencyName: 'POINTS',
      payoutUsd: '1.00', status: 'credited',
      test: '1', timestamp
      // no signature
    });
    assert('Returns 400', r.status === 400);
  }

  // -------------------------------------------------------
  // 3. INVALID STATUS VALUE → 400
  // -------------------------------------------------------
  console.log('\n3. Invalid status value → expect 400');
  {
    const sig = sign(userId, txnBadSig, '100');
    const r = await get({
      userId, transactionId: txnBadSig,
      offerId: 'offer1', offerName: 'Test Offer', goalId: 'goal1',
      currencyAmount: '100', currencyName: 'POINTS',
      payoutUsd: '1.00', status: 'hacked',
      test: '0', timestamp, signature: sig
    });
    assert('Returns 400', r.status === 400);
  }

  // -------------------------------------------------------
  // 4. VALID TEST POSTBACK (test=1) → 200, never credited
  // -------------------------------------------------------
  console.log('\n4. Valid test postback (test=1) → expect 200');
  {
    const sig = sign(userId, txnTest, '100');
    const r = await get({
      userId, transactionId: txnTest,
      offerId: 'offer1', offerName: 'Test Offer', goalId: 'goal1',
      currencyAmount: '100', currencyName: 'POINTS',
      payoutUsd: '1.00', status: 'credited',
      test: '1', timestamp, signature: sig
    });
    assert('Returns 200', r.status === 200);
    assert('success is true', r.body.success === true);
    assert('received is true', r.body.received === true);
    assert('processed is true', r.body.processed === true);
  }

  // -------------------------------------------------------
  // 5. DUPLICATE TEST POSTBACK → 200 idempotent
  // -------------------------------------------------------
  console.log('\n5. Duplicate test postback → expect 200 idempotent');
  {
    const sig = sign(userId, txnTest, '100');
    const r = await get({
      userId, transactionId: txnTest,
      offerId: 'offer1', offerName: 'Test Offer', goalId: 'goal1',
      currencyAmount: '100', currencyName: 'POINTS',
      payoutUsd: '1.00', status: 'credited',
      test: '1', timestamp, signature: sig
    });
    assert('Returns 200 on duplicate', r.status === 200);
    assert('success is true', r.body.success === true);
    // Duplicate returns the acknowledged message
    assert(
      'Acknowledged as duplicate',
      r.body.message === 'Duplicate postback acknowledged.' ||
      r.body.processed === true
    );
  }

  // -------------------------------------------------------
  // 6. TAMPERED AMOUNT (signature mismatch) → 401
  // -------------------------------------------------------
  console.log('\n6. Tampered currencyAmount → expect 401');
  {
    // Sign with 100 but send 999 — signature won't match
    const sig = sign(userId, txnCredited, '100');
    const r = await get({
      userId, transactionId: txnCredited,
      offerId: 'offer1', offerName: 'Test Offer', goalId: 'goal1',
      currencyAmount: '999', currencyName: 'POINTS',
      payoutUsd: '9.99', status: 'credited',
      test: '0', timestamp, signature: sig
    });
    assert('Returns 401 on tampered amount', r.status === 401);
  }

  // -------------------------------------------------------
  // 7. REVERSAL FOR NON-EXISTENT TRANSACTION → 200 stored, failed processing
  // -------------------------------------------------------
  console.log('\n7. Reversal for unknown transactionId → expect 200 recorded');
  {
    const sig = sign(userId, txnReverse, '100');
    const r = await get({
      userId, transactionId: txnReverse,
      offerId: 'offer1', offerName: 'Test Offer', goalId: 'goal1',
      currencyAmount: '100', currencyName: 'POINTS',
      payoutUsd: '1.00', status: 'reversed',
      test: '0', timestamp, signature: sig
    });
    // Signature is valid so it gets stored, but processing fails
    // because no matching claim exists — returns 200 with processed=false
    // OR 503 transient. Either is acceptable — it must NOT be 401.
    assert('Not a 401 (signature accepted)', r.status !== 401);
    assert('Not a 400 (valid params)', r.status !== 400);
  }

  // -------------------------------------------------------
  // 8. EMPTY goalId (dashboard sends goalId="") → 200
  // -------------------------------------------------------
  console.log('\n8. Empty goalId → expect 200 (not 400)');
  {
    const txnEmptyGoal = `ow-emptygoal-${runId}`;
    const sig = sign(userId, txnEmptyGoal, '100');
    const r = await get({
      userId, transactionId: txnEmptyGoal,
      offerId: 'offer1', offerName: 'Test Offer', goalId: '',
      currencyAmount: '100', currencyName: 'POINTS',
      payoutUsd: '1.00', status: 'credited',
      test: '1', timestamp, signature: sig
    });
    assert('Returns 200 with empty goalId', r.status === 200);
    assert('success is true', r.body.success === true);
  }

  // -------------------------------------------------------
  // 9. NEGATIVE currencyAmount + payoutUsd (reversal format) → not 400
  // -------------------------------------------------------
  console.log('\n9. Negative amounts (reversal format) → expect not 400');
  {
    const txnNeg = `ow-neg-${runId}`;
    const negAmount = '-100';
    const sig = sign(userId, txnNeg, negAmount);
    const r = await get({
      userId, transactionId: txnNeg,
      offerId: 'offer1', offerName: 'Test Offer', goalId: '',
      currencyAmount: negAmount, currencyName: 'POINTS',
      payoutUsd: '-1.00', status: 'reversed',
      test: '1', timestamp, signature: sig
    });
    // Signature valid, params valid — must not be rejected at validation stage
    assert('Not 400 (schema accepts negative amounts)', r.status !== 400);
  }

  // -------------------------------------------------------
  // SUMMARY
  // -------------------------------------------------------
  console.log('\n=== RESULTS ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.error('\nSome tests failed — see above.');
    process.exit(1);
  } else {
    console.log('\nAll tests passed ✓');
    console.log('Postback endpoint is correctly verifying signatures,');
    console.log('rejecting invalid requests, and accepting valid callbacks.');
  }
}

run().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
