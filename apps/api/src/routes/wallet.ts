import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import requireAuth from '../middleware/requireAuth.js';

const router = Router();

router.use(requireAuth);

// =========================================================
// GET /api/wallet/summary
// Returns balance, total earned, total withdrawn, pending.
// =========================================================

router.get('/summary', async (_req, res) => {
  const userId = res.locals.userId as string;

  try {
    // Credited balance = sum of all credits minus sum of all debits.
    const balanceResult = await pool.query(
      `SELECT
         COALESCE(SUM(
           CASE
             WHEN transaction_type IN (
               'survey_credit',
               'survey_reinstatement_credit',
               'offerwall_credit',
               'adjustment_credit'
             ) THEN amount
             WHEN transaction_type IN (
               'withdrawal_debit',
               'reversal',
               'offerwall_reversal',
               'adjustment_debit'
             ) THEN -amount
             ELSE 0
           END
         ), 0) AS balance,

         COALESCE(SUM(
           CASE
             WHEN transaction_type IN (
               'survey_credit',
               'survey_reinstatement_credit',
               'offerwall_credit',
               'adjustment_credit'
             ) THEN amount
             ELSE 0
           END
         ), 0) AS total_earned,

         COALESCE(SUM(
           CASE
             WHEN transaction_type = 'withdrawal_debit' THEN amount
             ELSE 0
           END
         ), 0) AS total_withdrawn,

         MAX(unit) AS unit

       FROM public.wallet_transactions
       WHERE user_id = $1`,
      [userId]
    );

    // Pending = approved survey claims not yet credited + approved offerwall claims not yet credited.
    const pendingResult = await pool.query(
      `SELECT
         COALESCE(
           (SELECT SUM(user_reward_amount)
            FROM public.survey_reward_claims
            WHERE user_id = $1
              AND provider_status = 'approved'
              AND wallet_status = 'pending'),
           0
         ) +
         COALESCE(
           (SELECT SUM(currency_amount)
            FROM public.offerwall_reward_claims
            WHERE user_id = $1
              AND provider_status = 'approved'
              AND wallet_status = 'pending'),
           0
         ) AS pending_rewards`,
      [userId]
    );

    const row = balanceResult.rows[0];
    const pendingRow = pendingResult.rows[0];
    const unit = row.unit ?? 'pts';

    res.status(200).json({
      success: true,
      summary: {
        balance: Number(row.balance),
        unit,
        totalEarned: Number(row.total_earned),
        totalWithdrawn: Number(row.total_withdrawn),
        pendingRewards: Number(pendingRow.pending_rewards),
        ptsPerDollar: 100,
        country: (res.locals.country as string | undefined) ?? null,
        fees: {
          withdrawalFeePercent: 5,
          minWithdrawalPts: 2500,
          note: 'A 5% platform fee applies to all withdrawals. Minimum 2,500 pts ($25). Payments via M-Pesa.'
        }
      }
    });
  } catch (error) {
    console.error('Wallet summary error:', error);
    res.status(500).json({ success: false, message: 'Unable to load wallet summary.' });
  }
});

// =========================================================
// GET /api/wallet/transactions
// Returns paginated transaction history.
// =========================================================

const limitSchema = z.coerce.number().int().min(1).max(100).default(30);

router.get('/transactions', async (req, res) => {
  const userId = res.locals.userId as string;
  const parsed = limitSchema.safeParse(req.query.limit);
  const limit = parsed.success ? parsed.data : 30;

  try {
    const result = await pool.query(
      `SELECT
         id,
         transaction_type AS "transactionType",
         amount,
         unit,
         description,
         created_at AS "createdAt"
       FROM public.wallet_transactions
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [userId, limit]
    );

    res.status(200).json({
      success: true,
      transactions: result.rows.map(r => ({
        ...r,
        amount: Number(r.amount),
      }))
    });
  } catch (error) {
    console.error('Wallet transactions error:', error);
    res.status(500).json({ success: false, message: 'Unable to load transactions.' });
  }
});

// =========================================================
// POST /api/wallet/withdraw
// Submits a withdrawal request (M-Pesa, manual processing).
// =========================================================

router.post('/withdraw', async (req, res) => {
  const userId = res.locals.userId as string;

  try {
    // Check balance.
    const balanceResult = await pool.query(
      `SELECT
         COALESCE(SUM(
           CASE
             WHEN transaction_type IN (
               'survey_credit', 'survey_reinstatement_credit',
               'offerwall_credit', 'adjustment_credit'
             ) THEN amount
             WHEN transaction_type IN (
               'withdrawal_debit', 'reversal',
               'offerwall_reversal', 'adjustment_debit'
             ) THEN -amount
             ELSE 0
           END
         ), 0) AS balance,
         MAX(unit) AS unit
       FROM public.wallet_transactions
       WHERE user_id = $1`,
      [userId]
    );

    const balance = Number(balanceResult.rows[0].balance);
    const unit = balanceResult.rows[0].unit ?? 'pts';
    const MIN_WITHDRAWAL = 2500;

    if (balance < MIN_WITHDRAWAL) {
      res.status(400).json({
        success: false,
        message: `Minimum withdrawal is ${MIN_WITHDRAWAL.toLocaleString()} ${unit} ($25.00). Your balance is ${balance.toLocaleString()} ${unit}.`
      });
      return;
    }

    // Check for an existing pending withdrawal request.
    const existingResult = await pool.query(
      `SELECT id FROM public.withdrawal_requests
       WHERE user_id = $1
         AND status = 'pending'
       LIMIT 1`,
      [userId]
    );

    if (existingResult.rowCount && existingResult.rowCount > 0) {
      res.status(409).json({
        success: false,
        message: 'You already have a pending withdrawal request. Please wait for it to be reviewed before submitting another.'
      });
      return;
    }

    // Validate phone number if provided.
    const phoneNumber = typeof req.body?.phoneNumber === 'string'
      ? req.body.phoneNumber.trim() || null
      : null;

    // Create the withdrawal request record.
    await pool.query(
      `INSERT INTO public.withdrawal_requests (
         user_id, requested_amount, unit, payment_method, phone_number
       ) VALUES ($1, $2, $3, 'mpesa', $4)`,
      [userId, balance, unit, phoneNumber]
    );

    res.status(200).json({
      success: true,
      message: `Withdrawal request submitted for ${balance.toLocaleString()} ${unit} ($${(balance / 100).toFixed(2)}). Your request will be reviewed and processed within 1–3 business days via M-Pesa.`
    });
  } catch (error) {
    console.error('Withdrawal request error:', error);
    res.status(500).json({ success: false, message: 'Unable to submit withdrawal request.' });
  }
});

export default router;
