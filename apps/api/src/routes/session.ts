import { Router } from 'express';
import { createHash } from 'node:crypto';
import { pool } from '../db.js';

const router = Router();

const SESSION_COOKIE = 'avenza_session';

router.get('/me', async (req, res) => {
  try {
    const token = req.cookies?.[SESSION_COOKIE];

    if (
      typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(token)
    ) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.'
      });
    }

    const tokenHash = createHash('sha256')
      .update(token)
      .digest('hex');

    const result = await pool.query(
      `SELECT
        u.id,
        u.username,
        u.display_name AS "displayName",
        CASE WHEN sp.user_id IS NOT NULL AND sp.consented_at IS NOT NULL
             THEN true ELSE false END AS "hasSurveyProfile",
        EXISTS (
          SELECT 1 FROM public.user_roles
          WHERE user_id = u.id
            AND role_name = 'admin'
            AND revoked_at IS NULL
        ) AS "isAdmin"
       FROM public.user_sessions s
       JOIN public.users u ON u.id = s.user_id
       LEFT JOIN public.user_survey_profiles sp ON sp.user_id = u.id
       WHERE s.session_token_hash = $1
         AND s.expires_at > NOW()
         AND s.revoked_at IS NULL
       LIMIT 1`,
      [tokenHash]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Session expired or invalid.'
      });
    }

    await pool.query(
      `UPDATE public.user_sessions
       SET last_seen_at = NOW()
       WHERE session_token_hash = $1`,
      [tokenHash]
    );

    return res.status(200).json({
      success: true,
      user: result.rows[0]
    });

  } catch (error) {
    console.error('Session verification error:', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to verify session.'
    });
  }
});

export default router;
