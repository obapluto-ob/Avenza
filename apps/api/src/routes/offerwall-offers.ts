import { Router } from 'express';
import { randomUUID } from 'node:crypto';

import { pool } from '../db.js';
import requireAuth from '../middleware/requireAuth.js';

const router = Router();

// GET /offers — returns the user's stable offerwall provider ID.
// The iFrame embed uses this ID as the user identifier.
// No server-side feed call — OfferwallApi WAF blocks all server IPs.
router.get('/offers', requireAuth, async (req, res) => {
  const userId = res.locals.userId as string;

  try {
    const result = await pool.query(
      `SELECT offerwall_provider_id FROM public.users WHERE id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      res.status(401).json({ success: false, message: 'User not found.' });
      return;
    }

    let providerId: string = result.rows[0].offerwall_provider_id;

    if (!providerId) {
      providerId = randomUUID();
      await pool.query(
        `UPDATE public.users SET offerwall_provider_id = $2
         WHERE id = $1 AND offerwall_provider_id IS NULL`,
        [userId, providerId]
      );
    }

    res.status(200).json({ success: true, providerId });
  } catch (error) {
    console.error('Offerwall offers error:', error);
    res.status(500).json({ success: false, message: 'Unable to load offers.' });
  }
});

export default router;
