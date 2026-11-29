import { Router } from 'express';
import { randomUUID } from 'node:crypto';

import { pool } from '../db.js';
import requireAuth from '../middleware/requireAuth.js';
import { fetchOfferwallFeed } from '../integrations/offerwall/client.js';

const router = Router();

// =========================================================
// GET /offers
// Returns the combined OfferwallApi feed for the authenticated user.
// Uses the server-side feed API (API key auth).
// User IP is taken from the request — never from user input.
// =========================================================

router.get('/offers', requireAuth, async (req, res) => {
  const userId = res.locals.userId as string;

  // Get real user IP — Render sits behind a proxy so use x-forwarded-for.
  const userIp =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '0.0.0.0';

  try {
    // Ensure the user has a stable OfferwallApi provider ID (their subId).
    const providerIdResult = await pool.query(
      `SELECT offerwall_provider_id FROM public.users WHERE id = $1`,
      [userId]
    );

    if (providerIdResult.rows.length === 0) {
      res.status(401).json({ success: false, message: 'User not found.' });
      return;
    }

    let providerId: string = providerIdResult.rows[0].offerwall_provider_id;

    if (!providerId) {
      providerId = randomUUID();
      await pool.query(
        `UPDATE public.users SET offerwall_provider_id = $2
         WHERE id = $1 AND offerwall_provider_id IS NULL`,
        [userId, providerId]
      );
    }

    // Fetch the combined feed (PTC + Video + Shortlinks + Tasks + Offers).
    const feed = await fetchOfferwallFeed(providerId, userIp);

    if (feed.error) {
      console.error('OfferwallApi feed error:', feed.error);
      res.status(502).json({
        success: false,
        message: 'Unable to retrieve offers right now. Please try again.'
      });
      return;
    }

    res.status(200).json({
      success: true,
      providerId,
      items: feed.items,
      geo: feed.geo,
      app: feed.app,
      completedToday: feed.completedToday ?? [],
      message: feed.items.length > 0
        ? 'Offers retrieved successfully.'
        : 'No offers available right now.'
    });
  } catch (error) {
    console.error('Offerwall offers error:', error);
    res.status(502).json({
      success: false,
      message: 'Unable to retrieve offers right now. Please try again.'
    });
  }
});

export default router;
