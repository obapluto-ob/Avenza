import type { RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import { pool } from '../db.js';

const SESSION_COOKIE = 'avenza_session';

const requireAuth: RequestHandler = async (req, res, next) => {
  try {
    const token = req.cookies?.[SESSION_COOKIE];

    if (
      typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(token)
    ) {
      res.status(401).json({
        success: false,
        message: 'Authentication required.'
      });
      return;
    }

    const tokenHash = createHash('sha256')
      .update(token)
      .digest('hex');

    const result = await pool.query(
      `SELECT s.user_id
       FROM public.user_sessions s
       WHERE s.session_token_hash = $1
         AND s.expires_at > NOW()
         AND s.revoked_at IS NULL
       LIMIT 1`,
      [tokenHash]
    );

    if (result.rows.length === 0) {
      res.status(401).json({
        success: false,
        message: 'Session expired or invalid.'
      });
      return;
    }

    res.locals.userId = result.rows[0].user_id;

    await pool.query(
      `UPDATE public.user_sessions
       SET last_seen_at = NOW()
       WHERE session_token_hash = $1`,
      [tokenHash]
    );

    next();
  } catch (error) {
    console.error('Authentication middleware error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to authenticate request.'
    });
  }
};

export default requireAuth;
