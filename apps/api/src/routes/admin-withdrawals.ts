import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import requireAdmin from '../middleware/requireAdmin.js';

const router = Router();
router.use(requireAdmin);

const FEE_PERCENT = 0.05;
const MIN_WITHDRAWAL = 2500;

const reviewSchema = z.object({
  note: z.string().trim().max(500).optional()
});

// =========================================================
// GET /api/admin/withdrawals
// List all withdrawal requests, newest first.
// =========================================================

router.get('/', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'pending';

  const validStatuses = ['pending', 'approved', 'rejected', 'all'];
  if (!validStatuses.includes(status)) {
    res.status(400).json({ success: false, message: 'Invalid status filter.' });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT
         wr.id,
         wr.status,
         wr.requested_amount,
         wr.unit,
         wr.payment_method,
         wr.phone_number,
         wr.fee_amount,
         wr.net_amount,
         wr.review_note,
         wr.reviewed_at,
         wr.created_at,
         u.id          AS user_id,
         u.username,
         u.display_name,
         reviewer.username    AS reviewed_by_username,
         reviewer.display_name AS reviewed_by_name,
         -- Live balance at query time
         COALESCE((
           SELECT SUM(
             CASE
               WHEN transaction_type IN (
                 'survey_credit','survey_reinstatement_credit',
                 'offerwall_credit','adjustment_credit'
               ) THEN amount
               WHEN transaction_type IN (
                 'withdrawal_debit','reversal',
                 'offerwall_reversal','adjustment_debit'
               ) THEN -amount
               ELSE 0
             END
           )
           FROM public.wallet_transactions
           WHERE user_id = u.id
         ), 0) AS current_balance
       FROM public.withdrawal_requests wr
       JOIN public.users u ON u.id = wr.user_id
       LEFT JOIN public.users reviewer ON reviewer.id = wr.reviewed_by
       WHERE ($1 = 'all' OR wr.status = $1)
       ORDER BY wr.created_at DESC
       LIMIT 200`,
      [status]
    );

    res.json({
      success: true,
      requests: result.rows.map(r => ({
        ...r,
        requested_amount: Number(r.requested_amount),
        fee_amount: r.fee_amount !== null ? Number(r.fee_amount) : null,
        net_amount: r.net_amount !== null ? Number(r.net_amount) : null,
        current_balance: Number(r.current_balance)
      }))
    });
  } catch (error) {
    console.error('Admin withdrawal list error:', error);
    res.status(500).json({ success: false, message: 'Unable to load withdrawal requests.' });
  }
});


// =========================================================
// POST /api/admin/withdrawals/:id/approve
// Approve a pending withdrawal — atomically debits wallet.
// =========================================================

router.post('/:id/approve', async (req, res) => {
  const requestId = req.params.id;
  const actorId = res.locals.userId as string;

  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid request body.' });
    return;
  }

  const { note } = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Lock the request row.
    const reqResult = await client.query(
      `SELECT wr.id, wr.user_id, wr.status, wr.unit
       FROM public.withdrawal_requests wr
       WHERE wr.id = $1
       FOR UPDATE`,
      [requestId]
    );

    if (reqResult.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Withdrawal request not found.' });
      return;
    }

    const request = reqResult.rows[0];

    if (request.status !== 'pending') {
      await client.query('ROLLBACK');
      res.status(409).json({
        success: false,
        message: `Request is already ${request.status}.`
      });
      return;
    }

    // Calculate live balance at approval time.
    const balanceResult = await client.query(
      `SELECT COALESCE(SUM(
         CASE
           WHEN transaction_type IN (
             'survey_credit','survey_reinstatement_credit',
             'offerwall_credit','adjustment_credit'
           ) THEN amount
           WHEN transaction_type IN (
             'withdrawal_debit','reversal',
             'offerwall_reversal','adjustment_debit'
           ) THEN -amount
           ELSE 0
         END
       ), 0) AS balance
       FROM public.wallet_transactions
       WHERE user_id = $1`,
      [request.user_id]
    );

    const balance = Number(balanceResult.rows[0].balance);

    if (balance < MIN_WITHDRAWAL) {
      await client.query('ROLLBACK');
      res.status(400).json({
        success: false,
        message: `User balance (${balance.toLocaleString()} ${request.unit}) is below the minimum withdrawal of ${MIN_WITHDRAWAL.toLocaleString()} ${request.unit}.`
      });
      return;
    }

    const feeAmount = Math.round(balance * FEE_PERCENT * 100) / 100;
    const netAmount = Math.round((balance - feeAmount) * 100) / 100;

    // Insert the wallet debit.
    const txResult = await client.query(
      `INSERT INTO public.wallet_transactions (
         user_id,
         transaction_type,
         amount,
         unit,
         withdrawal_request_id,
         idempotency_key,
         description,
         metadata
       )
       VALUES ($1, 'withdrawal_debit', $2, $3, $4,
               'withdrawal:' || $4::TEXT,
               'Withdrawal approved — M-Pesa payment',
               $5::jsonb)
       RETURNING id`,
      [
        request.user_id,
        balance,
        request.unit,
        requestId,
        JSON.stringify({
          gross_amount: balance,
          fee_amount: feeAmount,
          net_amount: netAmount,
          fee_percent: FEE_PERCENT * 100,
          payment_method: 'mpesa',
          approved_by: actorId
        })
      ]
    );

    const walletTxId = txResult.rows[0].id;

    // Update the request to approved.
    await client.query(
      `UPDATE public.withdrawal_requests
       SET
         status                = 'approved',
         reviewed_by           = $1,
         review_note           = $2,
         reviewed_at           = NOW(),
         wallet_transaction_id = $3,
         fee_amount            = $4,
         net_amount            = $5,
         updated_at            = NOW()
       WHERE id = $6`,
      [actorId, note ?? null, walletTxId, feeAmount, netAmount, requestId]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: `Withdrawal approved. Debited ${balance.toLocaleString()} ${request.unit}. Net payout: ${netAmount.toLocaleString()} ${request.unit} after ${FEE_PERCENT * 100}% fee.`,
      grossAmount: balance,
      feeAmount,
      netAmount,
      unit: request.unit
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Withdrawal approval error:', error);
    res.status(500).json({ success: false, message: 'Unable to approve withdrawal.' });
  } finally {
    client.release();
  }
});


// =========================================================
// POST /api/admin/withdrawals/:id/reject
// Reject a pending withdrawal — no wallet change.
// =========================================================

router.post('/:id/reject', async (req, res) => {
  const requestId = req.params.id;
  const actorId = res.locals.userId as string;

  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Invalid request body.' });
    return;
  }

  const { note } = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const reqResult = await client.query(
      `SELECT id, status FROM public.withdrawal_requests
       WHERE id = $1 FOR UPDATE`,
      [requestId]
    );

    if (reqResult.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Withdrawal request not found.' });
      return;
    }

    if (reqResult.rows[0].status !== 'pending') {
      await client.query('ROLLBACK');
      res.status(409).json({
        success: false,
        message: `Request is already ${reqResult.rows[0].status}.`
      });
      return;
    }

    await client.query(
      `UPDATE public.withdrawal_requests
       SET
         status      = 'rejected',
         reviewed_by = $1,
         review_note = $2,
         reviewed_at = NOW(),
         updated_at  = NOW()
       WHERE id = $3`,
      [actorId, note ?? null, requestId]
    );

    await client.query('COMMIT');

    res.json({ success: true, message: 'Withdrawal request rejected.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Withdrawal rejection error:', error);
    res.status(500).json({ success: false, message: 'Unable to reject withdrawal.' });
  } finally {
    client.release();
  }
});

export default router;
