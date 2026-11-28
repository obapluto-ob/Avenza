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

    // Pending = approved claims not yet credited to wallet.
    const pendingResult = await pool.query(
      `SELECT COALESCE(SUM(user_reward_amount), 0) AS pending_rewards,
              MAX(reward_unit_name) AS unit
       FROM public.survey_reward_claims
       WHERE user_id = $1
         AND provider_status = 'approved'
         AND wallet_status = 'pending'`,
      [userId]
    );

    const row = balanceResult.rows[0];
    const pendingRow = pendingResult.rows[0];

    // Default unit to 'pts' when user has no transactions yet.
    const unit = row.unit ?? pendingRow.unit ?? 'pts';

    res.status(200).json({
      success: true,
      summary: {
        balance: Number(row.balance),
        unit,
        totalEarned: Number(row.total_earned),
        totalWithdrawn: Number(row.total_withdrawn),
        pendingRewards: Number(pendingRow.pending_rewards),
        // Fee structure shown to user
        fees: {
          withdrawalFeePercent: 5,       // 5% platform fee on withdrawal
          minWithdrawalPts: 1000,        // minimum points to withdraw
          note: 'A 5% platform fee applies to all withdrawals. Payments via M-Pesa or crypto.'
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

router.post('/withdraw', async (_req, res) => {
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

    if (balance <= 0) {
      res.status(400).json({
        success: false,
        message: 'Your balance is zero. Complete surveys or offers to earn rewards first.'
      });
      return;
    }

    // Check for an existing pending withdrawal request.
    const existingResult = await pool.query(
      `SELECT id FROM public.wallet_transactions
       WHERE user_id = $1
         AND transaction_type = 'withdrawal_debit'
         AND created_at > NOW() - INTERVAL '24 hours'
       LIMIT 1`,
      [userId]
    );

    if (existingResult.rowCount && existingResult.rowCount > 0) {
      res.status(409).json({
        success: false,
        message: 'You already have a withdrawal request in the last 24 hours. Please wait for it to be processed.'
      });
      return;
    }

    // Log the withdrawal request as a security event for admin review.
    // Actual debit happens when admin processes it.
    await pool.query(
      `INSERT INTO public.security_events (
         user_id, event_type, metadata, ip_address
       ) VALUES ($1, 'withdrawal_requested', $2::jsonb, $3)`,
      [
        userId,
        JSON.stringify({ balance, unit }),
        null
      ]
    );

    res.status(200).json({
      success: true,
      message: `Withdrawal request submitted for ${balance.toLocaleString()} ${unit}. Processing via M-Pesa within 1–3 business days.`
    });
  } catch (error) {
    console.error('Withdrawal request error:', error);
    res.status(500).json({ success: false, message: 'Unable to submit withdrawal request.' });
  }
});

export default router;
