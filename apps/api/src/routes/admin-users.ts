import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import requireAdmin from '../middleware/requireAdmin.js';

const router = Router();
router.use(requireAdmin);

// =========================================================
// ALL USERS WITH STATS
// GET /api/admin/users/all
// =========================================================

router.get('/all', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         u.id,
         u.username,
         u.display_name,
         u.account_status,
         u.created_at,
         MAX(s.last_seen_at) AS last_seen_at,
         COALESCE(SUM(
           CASE
             WHEN t.transaction_type IN ('survey_credit','survey_reinstatement_credit','offerwall_credit','adjustment_credit') THEN t.amount
             WHEN t.transaction_type IN ('withdrawal_debit','reversal','offerwall_reversal','adjustment_debit') THEN -t.amount
             ELSE 0
           END
         ), 0) AS balance,
         COALESCE(MAX(t.unit), 'pts') AS unit,
         COUNT(DISTINCT oc.id) AS offerwall_claims,
         COUNT(DISTINCT oc.id) FILTER (WHERE oc.wallet_status = 'credited') AS offerwall_credited,
         COUNT(DISTINCT ss.id) AS survey_sessions,
         EXISTS (
           SELECT 1 FROM public.user_roles r
           WHERE r.user_id = u.id AND r.role_name = 'admin' AND r.revoked_at IS NULL
         ) AS is_admin
       FROM public.users u
       LEFT JOIN public.user_sessions s ON s.user_id = u.id AND s.revoked_at IS NULL
       LEFT JOIN public.wallet_transactions t ON t.user_id = u.id
       LEFT JOIN public.offerwall_reward_claims oc ON oc.user_id = u.id
       LEFT JOIN public.survey_sessions ss ON ss.user_id = u.id
       GROUP BY u.id
       ORDER BY u.created_at ASC`
    );
    res.json({ success: true, users: result.rows });
  } catch (error) {
    console.error('Admin users list error:', error);
    res.status(500).json({ success: false, message: 'Unable to retrieve users.' });
  }
});

// =========================================================
// ACTIVITY FEED — last 100 events across all users
// GET /api/admin/users/activity
// =========================================================

router.get('/activity', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 200);
  try {
    const result = await pool.query(
      `SELECT * FROM (
         SELECT
           'offerwall_postback' AS event_type,
           e.id,
           e.created_at,
           u.username,
           u.display_name,
           e.offer_name AS detail,
           e.payout_usd::TEXT AS amount,
           e.processing_status AS status,
           e.is_test
         FROM public.offerwall_postback_events e
         LEFT JOIN public.users u ON u.id = e.user_id

         UNION ALL

         SELECT
           'wallet_tx' AS event_type,
           t.id,
           t.created_at,
           u.username,
           u.display_name,
           t.transaction_type AS detail,
           t.amount::TEXT AS amount,
           'completed' AS status,
           FALSE AS is_test
         FROM public.wallet_transactions t
         JOIN public.users u ON u.id = t.user_id

         UNION ALL

         SELECT
           'login' AS event_type,
           s.id,
           s.created_at,
           u.username,
           u.display_name,
           'session_created' AS detail,
           NULL AS amount,
           'completed' AS status,
           FALSE AS is_test
         FROM public.user_sessions s
         JOIN public.users u ON u.id = s.user_id
         WHERE s.created_at > NOW() - INTERVAL '7 days'
       ) feed
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ success: true, activity: result.rows });
  } catch (error) {
    console.error('Admin activity feed error:', error);
    res.status(500).json({ success: false, message: 'Unable to retrieve activity.' });
  }
});

// =========================================================
// FRAUD SIGNALS
// GET /api/admin/users/fraud
// =========================================================

const fraudLimitSchema = z.coerce.number().int().min(1).max(200).default(50);

router.get('/fraud', async (req, res) => {
  const parsed = fraudLimitSchema.safeParse(req.query.limit ?? 50);
  const limit = parsed.success ? parsed.data : 50;

  try {
    const [dupeNames, rapidClaims, unknownSubs, failedPostbacks] = await Promise.all([

      pool.query(
        `SELECT
           display_name,
           COUNT(*) AS account_count,
           ARRAY_AGG(username ORDER BY created_at) AS usernames,
           MIN(created_at) AS first_created
         FROM public.users
         GROUP BY display_name
         HAVING COUNT(*) > 1
         ORDER BY account_count DESC
         LIMIT $1`,
        [limit]
      ),

      pool.query(
        `SELECT
           u.username,
           u.display_name,
           COUNT(*) AS claims_in_window,
           MIN(oc.created_at) AS window_start,
           MAX(oc.created_at) AS window_end
         FROM public.offerwall_reward_claims oc
         JOIN public.users u ON u.id = oc.user_id
         WHERE oc.created_at > NOW() - INTERVAL '24 hours'
         GROUP BY u.id, u.username, u.display_name,
                  DATE_TRUNC('hour', oc.created_at),
                  FLOOR(EXTRACT(EPOCH FROM oc.created_at) / 600)
         HAVING COUNT(*) > 3
         ORDER BY claims_in_window DESC
         LIMIT $1`,
        [limit]
      ),

      pool.query(
        `SELECT
           provider_user_id,
           COUNT(*) AS event_count,
           SUM(payout_usd) AS total_payout_usd,
           MAX(created_at) AS last_seen
         FROM public.offerwall_postback_events
         WHERE user_id IS NULL
           AND is_test = FALSE
         GROUP BY provider_user_id
         ORDER BY event_count DESC
         LIMIT $1`,
        [limit]
      ),

      pool.query(
        `SELECT
           e.id,
           e.provider_user_id,
           e.offer_name,
           e.payout_usd,
           e.processing_error,
           e.created_at,
           u.username
         FROM public.offerwall_postback_events e
         LEFT JOIN public.users u ON u.id = e.user_id
         WHERE e.processing_status = 'failed'
         ORDER BY e.created_at DESC
         LIMIT $1`,
        [limit]
      ),
    ]);

    res.json({
      success: true,
      fraud: {
        duplicateDisplayNames: dupeNames.rows,
        rapidTaskCompletions: rapidClaims.rows,
        unknownPostbackSubs: unknownSubs.rows,
        failedPostbacks: failedPostbacks.rows,
      }
    });
  } catch (error) {
    console.error('Admin fraud signals error:', error);
    res.status(500).json({ success: false, message: 'Unable to retrieve fraud signals.' });
  }
});

// =========================================================
// PER-USER PROVIDER AUDIT
// GET /api/admin/users/:username/audit
// NOTE: must be registered BEFORE /:username to avoid
// Express matching 'audit' as the username param.
// Full history: OfferwallApi postbacks, MyPinio sessions,
// wallet transactions — grouped by provider for admin review
// =========================================================

router.get('/:username/audit', async (req, res) => {
  const username = req.params.username?.toLowerCase();
  if (!username || !/^[a-z0-9_]{3,24}$/.test(username)) {
    res.status(400).json({ success: false, message: 'Invalid username.' });
    return;
  }

  try {
    const userRow = await pool.query(
      `SELECT id, username, display_name, account_status, created_at
       FROM public.users WHERE username = $1 LIMIT 1`,
      [username]
    );
    if (userRow.rows.length === 0) {
      res.status(404).json({ success: false, message: 'User not found.' });
      return;
    }
    const userId = userRow.rows[0].id;

    const [offerwallPostbacks, offerwallClaims, surveySessions, walletTxns, loginSessions] = await Promise.all([

      // OfferwallApi — every postback received for this user
      pool.query(
        `SELECT
           id, provider_transaction_id, offer_id, offer_name,
           currency_amount, currency_name, payout_usd,
           status, is_test, processing_status, processing_error,
           verified_at, verified_payout_usd, created_at
         FROM public.offerwall_postback_events
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [userId]
      ),

      // OfferwallApi — reward claims and their funding/wallet state
      pool.query(
        `SELECT
           id, provider_transaction_id, offer_id, offer_name,
           currency_amount, currency_name, verified_payout_usd,
           provider_status, funding_status, wallet_status,
           credited_at, reversed_at, funds_received_at, created_at
         FROM public.offerwall_reward_claims
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [userId]
      ),

      // MyPinio — survey sessions
      pool.query(
        `SELECT
           id, status, started_at,
           completed_at, screenout_reason, created_at
         FROM public.survey_sessions
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [userId]
      ),

      // Wallet — all transactions with provider context
      pool.query(
        `SELECT
           id, transaction_type, amount, unit,
           description, idempotency_key,
           survey_session_id, offerwall_reward_claim_id,
           created_at
         FROM public.wallet_transactions
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [userId]
      ),

      // Login sessions for timeline
      pool.query(
        `SELECT id, created_at, last_seen_at, expires_at, revoked_at, ip_address
         FROM public.user_sessions
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [userId]
      ),
    ]);

    res.json({
      success: true,
      user: userRow.rows[0],
      audit: {
        offerwall: {
          postbacks: offerwallPostbacks.rows,
          claims: offerwallClaims.rows,
        },
        mypinio: {
          sessions: surveySessions.rows,
        },
        wallet: {
          transactions: walletTxns.rows,
        },
        sessions: loginSessions.rows,
      }
    });
  } catch (error) {
    console.error('Admin user audit error:', error);
    res.status(500).json({ success: false, message: 'Unable to retrieve user audit.' });
  }
});

// =========================================================
// SINGLE USER DETAIL
// GET /api/admin/users/:username
// NOTE: must be registered AFTER /:username/audit
// =========================================================

router.get('/:username', async (req, res) => {
  const username = req.params.username?.toLowerCase();
  if (!username || !/^[a-z0-9_]{3,24}$/.test(username)) {
    res.status(400).json({ success: false, message: 'Invalid username.' });
    return;
  }

  try {
    const [userRow, claims, sessions, txns] = await Promise.all([
      pool.query(
        `SELECT
           u.id, u.username, u.display_name, u.account_status, u.created_at,
           COALESCE(SUM(
             CASE
               WHEN t.transaction_type IN ('survey_credit','survey_reinstatement_credit','offerwall_credit','adjustment_credit') THEN t.amount
               WHEN t.transaction_type IN ('withdrawal_debit','reversal','offerwall_reversal','adjustment_debit') THEN -t.amount
               ELSE 0
             END
           ), 0) AS balance,
           COALESCE(MAX(t.unit), 'pts') AS unit
         FROM public.users u
         LEFT JOIN public.wallet_transactions t ON t.user_id = u.id
         WHERE u.username = $1
         GROUP BY u.id`,
        [username]
      ),
      pool.query(
        `SELECT id, offer_name, currency_amount, currency_name,
                verified_payout_usd, provider_status, funding_status,
                wallet_status, created_at
         FROM public.offerwall_reward_claims
         WHERE user_id = (SELECT id FROM public.users WHERE username = $1)
         ORDER BY created_at DESC LIMIT 50`,
        [username]
      ),
      pool.query(
        `SELECT id, created_at, last_seen_at, expires_at, revoked_at
         FROM public.user_sessions
         WHERE user_id = (SELECT id FROM public.users WHERE username = $1)
         ORDER BY created_at DESC LIMIT 20`,
        [username]
      ),
      pool.query(
        `SELECT id, transaction_type, amount, unit, description, created_at
         FROM public.wallet_transactions
         WHERE user_id = (SELECT id FROM public.users WHERE username = $1)
         ORDER BY created_at DESC LIMIT 50`,
        [username]
      ),
    ]);

    if (userRow.rows.length === 0) {
      res.status(404).json({ success: false, message: 'User not found.' });
      return;
    }

    res.json({
      success: true,
      user: userRow.rows[0],
      claims: claims.rows,
      sessions: sessions.rows,
      transactions: txns.rows,
    });
  } catch (error) {
    console.error('Admin user detail error:', error);
    res.status(500).json({ success: false, message: 'Unable to retrieve user detail.' });
  }
});

export default router;
