import { Router } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';

import { pool } from '../db.js';
import requireAdmin from '../middleware/requireAdmin.js';

const router = Router();

router.use(requireAdmin);

const uuidSchema = z.string().uuid();

const createReconciliationSchema = z.object({
  externalReference: z.string().trim().min(1).max(200),
  totalAmountUsd: z.number().positive().finite(),
  notes: z.string().max(1000).optional()
});

const addAllocationSchema = z.object({
  rewardClaimId: z.string().uuid(),
  allocatedAmountUsd: z.number().positive().finite()
});

const confirmSchema = z.object({
  receivedAt: z.string().datetime({ offset: true })
});

// =========================================================
// LIST PENDING OFFERWALL REWARD CLAIMS
// GET /api/admin/offerwall/claims
// =========================================================

router.get('/claims', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         c.id,
         c.provider_transaction_id,
         c.offer_id,
         c.offer_name,
         c.currency_amount,
         c.currency_name,
         c.verified_payout_usd,
         c.provider_status,
         c.funding_status,
         c.wallet_status,
         c.created_at,
         u.username,
         u.display_name
       FROM public.offerwall_reward_claims c
       JOIN public.users u ON u.id = c.user_id
       WHERE c.funding_status = 'pending'
         AND c.provider_status = 'approved'
       ORDER BY c.created_at ASC`
    );

    res.json({ success: true, claims: result.rows });
  } catch (error) {
    console.error('Offerwall claims listing error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to retrieve Offerwall claims.'
    });
  }
});

// =========================================================
// LIST RECENT POSTBACK EVENTS (for debugging)
// GET /api/admin/offerwall/events
// =========================================================

router.get('/events', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         e.id,
         e.provider_transaction_id,
         e.offer_name,
         e.currency_amount,
         e.currency_name,
         e.payout_usd,
         e.status,
         e.is_test,
         e.processing_status,
         e.processing_error,
         e.created_at,
         u.username
       FROM public.offerwall_postback_events e
       LEFT JOIN public.users u ON u.id = e.user_id
       ORDER BY e.created_at DESC
       LIMIT 50`
    );
    res.json({ success: true, events: result.rows });
  } catch (error) {
    console.error('Offerwall events listing error:', error);
    res.status(500).json({ success: false, message: 'Unable to retrieve events.' });
  }
});

// =========================================================
// DIRECT-CREDIT A SINGLE CLAIM (one-click admin approval)
// POST /api/admin/offerwall/claims/:id/credit
//
// Creates a synthetic reconciliation, allocates the full
// payout, confirms it — the DB trigger then auto-credits
// the user's wallet immediately.
// =========================================================

router.post('/claims/:id/credit', async (req, res) => {
  const parsedId = uuidSchema.safeParse(req.params.id);
  if (!parsedId.success) {
    res.status(400).json({ success: false, message: 'Invalid claim ID.' });
    return;
  }

  const claimId = parsedId.data;
  const actorId = res.locals.userId as string;

  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch {
    res.status(503).json({ success: false, message: 'Database unavailable.' });
    return;
  }

  try {
    await client.query('BEGIN');

    // Lock and validate the claim.
    const claimResult = await client.query(
      `SELECT id, user_id, currency_amount, currency_name, verified_payout_usd,
              provider_status, funding_status, wallet_status
       FROM public.offerwall_reward_claims
       WHERE id = $1
       FOR UPDATE`,
      [claimId]
    );

    if (claimResult.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Claim not found.' });
      return;
    }

    const claim = claimResult.rows[0];

    if (claim.provider_status !== 'approved') {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Claim is not in approved state.' });
      return;
    }

    if (claim.funding_status === 'confirmed') {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Claim is already funded.' });
      return;
    }

    if (claim.wallet_status === 'credited') {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Claim is already credited.' });
      return;
    }

    // Create a confirmed reconciliation for this single claim.
    const reconRef = `admin-direct:${claimId}`;
    const reconResult = await client.query(
      `INSERT INTO public.offerwall_funding_reconciliations (
         external_reference, total_amount, status,
         received_at, confirmed_at, confirmed_by, notes
       )
       VALUES ($1, $2, 'confirmed', NOW(), NOW(), $3, 'Admin direct credit')
       ON CONFLICT (external_reference) DO NOTHING
       RETURNING id`,
      [reconRef, claim.verified_payout_usd, actorId]
    );

    let reconId: string;
    if (reconResult.rows.length > 0) {
      reconId = reconResult.rows[0].id;
    } else {
      const existing = await client.query(
        `SELECT id FROM public.offerwall_funding_reconciliations WHERE external_reference = $1`,
        [reconRef]
      );
      reconId = existing.rows[0].id;
    }

    // Allocate the full payout.
    await client.query(
      `INSERT INTO public.offerwall_funding_allocations (
         reconciliation_id, reward_claim_id, allocated_amount_usd
       )
       VALUES ($1, $2, $3)
       ON CONFLICT (reconciliation_id, reward_claim_id) DO NOTHING`,
      [reconId, claimId, claim.verified_payout_usd]
    );

    // Directly set funding_status=confirmed + funds_received_at.
    // The offerwall_reward_claim_auto_credit trigger fires here
    // and inserts the wallet_transaction + sets wallet_status=credited.
    await client.query(
      `UPDATE public.offerwall_reward_claims
       SET funding_status = 'confirmed',
           funds_received_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
         AND funding_status <> 'confirmed'`,
      [claimId]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Claim credited to user wallet.'
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('Offerwall direct credit error:', error);
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : 'Unable to credit claim.'
    });
  } finally {
    client.release();
  }
});

// =========================================================
// CREATE DRAFT RECONCILIATION
// POST /api/admin/offerwall/reconciliations
// =========================================================

router.post('/reconciliations', async (req, res) => {
  const parsed = createReconciliationSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: 'Provide externalReference and totalAmountUsd.'
    });
    return;
  }

  const { externalReference, totalAmountUsd, notes } = parsed.data;

  try {
    const result = await pool.query(
      `INSERT INTO public.offerwall_funding_reconciliations (
         external_reference,
         total_amount,
         notes
       )
       VALUES ($1, $2, $3)
       RETURNING id, external_reference, total_amount, status, created_at`,
      [externalReference, totalAmountUsd, notes ?? null]
    );

    res.status(201).json({
      success: true,
      reconciliation: result.rows[0]
    });
  } catch (error) {
    console.error('Offerwall reconciliation creation error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to create reconciliation.'
    });
  }
});

// =========================================================
// ADD ALLOCATION TO DRAFT RECONCILIATION
// POST /api/admin/offerwall/reconciliations/:id/allocations
// =========================================================

router.post('/reconciliations/:id/allocations', async (req, res) => {
  const parsedId = uuidSchema.safeParse(req.params.id);
  const parsedBody = addAllocationSchema.safeParse(req.body);

  if (!parsedId.success || !parsedBody.success) {
    res.status(400).json({
      success: false,
      message: 'Provide a valid reconciliation ID, rewardClaimId, and allocatedAmountUsd.'
    });
    return;
  }

  const reconciliationId = parsedId.data;
  const { rewardClaimId, allocatedAmountUsd } = parsedBody.data;

  try {
    const result = await pool.query(
      `INSERT INTO public.offerwall_funding_allocations (
         reconciliation_id,
         reward_claim_id,
         allocated_amount_usd
       )
       VALUES ($1, $2, $3)
       RETURNING id, reconciliation_id, reward_claim_id, allocated_amount_usd`,
      [reconciliationId, rewardClaimId, allocatedAmountUsd]
    );

    res.status(201).json({
      success: true,
      allocation: result.rows[0]
    });
  } catch (error) {
    console.error('Offerwall allocation error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to add allocation.'
    });
  }
});

// =========================================================
// CONFIRM RECONCILIATION (releases wallet credits)
// POST /api/admin/offerwall/reconciliations/:id/confirm
// =========================================================

router.post('/reconciliations/:id/confirm', async (req, res) => {
  const parsedId = uuidSchema.safeParse(req.params.id);
  const parsedBody = confirmSchema.safeParse(req.body);

  if (!parsedId.success || !parsedBody.success) {
    res.status(400).json({
      success: false,
      message: 'Provide a valid reconciliation ID and receivedAt timestamp.'
    });
    return;
  }

  const reconciliationId = parsedId.data;
  const actorId = res.locals.userId as string;
  const receivedAt = new Date(parsedBody.data.receivedAt);

  let client: PoolClient;

  try {
    client = await pool.connect();
  } catch {
    res.status(503).json({
      success: false,
      message: 'Database unavailable.'
    });
    return;
  }

  try {
    await client.query('BEGIN');

    const result = await client.query(
      `UPDATE public.offerwall_funding_reconciliations
       SET
         status = 'confirmed',
         received_at = $2,
         confirmed_at = NOW(),
         confirmed_by = $3,
         updated_at = NOW()
       WHERE id = $1
         AND status = 'draft'
       RETURNING id, status, total_amount, external_reference`,
      [reconciliationId, receivedAt, actorId]
    );

    if (result.rows.length === 0) {
      await client.query('ROLLBACK');

      res.status(404).json({
        success: false,
        message: 'Draft reconciliation not found.'
      });
      return;
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Reconciliation confirmed. Eligible wallet credits will be released automatically.',
      reconciliation: result.rows[0]
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }

    console.error('Offerwall reconciliation confirmation error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to confirm reconciliation.'
    });
  } finally {
    client.release();
  }
});

// =========================================================
// LIST RECONCILIATIONS
// GET /api/admin/offerwall/reconciliations
// =========================================================

router.get('/reconciliations', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         r.id,
         r.external_reference,
         r.total_amount,
         r.status,
         r.received_at,
         r.confirmed_at,
         r.notes,
         r.created_at,
         u.username AS confirmed_by_username
       FROM public.offerwall_funding_reconciliations r
       LEFT JOIN public.users u ON u.id = r.confirmed_by
       ORDER BY r.created_at DESC
       LIMIT 100`
    );

    res.json({ success: true, reconciliations: result.rows });
  } catch (error) {
    console.error('Offerwall reconciliations listing error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to retrieve reconciliations.'
    });
  }
});

export default router;
