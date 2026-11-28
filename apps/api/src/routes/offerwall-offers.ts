import { Router } from 'express';
import { randomUUID } from 'node:crypto';

import { pool } from '../db.js';
import requireAuth from '../middleware/requireAuth.js';
import verifyCountry from '../middleware/verifyCountry.js';
import { fetchOfferwallOffers } from '../integrations/offerwall/client.js';

const router = Router();

// =========================================================
// GET /offers
// Returns available Offerwall offers for the authenticated user.
// Country is determined server-side — never from user input.
// =========================================================

router.get('/offers', verifyCountry, requireAuth, async (_req, res) => {
  const userId = res.locals.userId as string;
  const country = res.locals.country as string;

  try {
    // Ensure the user has a stable Offerwall provider ID.
    // This is the opaque identifier we pass to Offerwall as userId.
    const providerIdResult = await pool.query(
      `SELECT offerwall_provider_id
       FROM public.users
       WHERE id = $1`,
      [userId]
    );

    if (providerIdResult.rows.length === 0) {
      res.status(401).json({
        success: false,
        message: 'User not found.'
      });
      return;
    }

    let providerId: string = providerIdResult.rows[0].offerwall_provider_id;

    if (!providerId) {
      providerId = randomUUID();

      await pool.query(
        `UPDATE public.users
         SET offerwall_provider_id = $2
         WHERE id = $1
           AND offerwall_provider_id IS NULL`,
        [userId, providerId]
      );
    }

    const result = await fetchOfferwallOffers(providerId, country);

    if (result.error) {
      console.error('Offerwall offers fetch error:', result.error);

      res.status(502).json({
        success: false,
        message: 'Unable to retrieve Offerwall offers right now.'
      });
      return;
    }

    const offers = result.offers ?? [];

    res.status(200).json({
      success: true,
      offers,
      message:
        offers.length > 0
          ? 'Offerwall offers retrieved successfully.'
          : 'No Offerwall offers are available right now.'
    });
  } catch (error) {
    console.error('Offerwall offers error:', error);

    res.status(502).json({
      success: false,
      message: 'Unable to retrieve Offerwall offers right now.'
    });
  }
});

export default router;
