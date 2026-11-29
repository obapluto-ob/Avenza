import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { pool } from '../db.js';
import requireAuth from '../middleware/requireAuth.js';
import detectProxy from '../middleware/detectProxy.js';
import { fetchMyPinioSurveys } from '../integrations/mypinio/client.js';
import { z } from 'zod';
import verifyCountry from '../middleware/verifyCountry.js';

const router = Router();

const MYPINIO_COUNTRY_LOCALES: Record<string, string> = {
  KE: 'en-KE',
  US: 'en-US',
  GB: 'en-GB',
  CA: 'en-CA',
  ZA: 'en-ZA',
  AU: 'en-AU'
};

const COUNTRY_NAMES: Record<string, string> = {
  KE: 'Kenya', US: 'United States', GB: 'United Kingdom',
  CA: 'Canada', ZA: 'South Africa', AU: 'Australia',
  NG: 'Nigeria', GH: 'Ghana', TZ: 'Tanzania', UG: 'Uganda',
};

function countryLabel(code: string): string {
  return COUNTRY_NAMES[code] ?? code;
}

// Detect the user's real country from Vercel geo header.
// Always fetches US surveys (most inventory) so every user sees something.
// The user's real country is passed back so the frontend/start route can gate eligibility.
function detectCountry(req: Parameters<Router>[0]): { userCountry: string } {
  const raw = (req.get('x-avenza-country') ?? '').toUpperCase();
  const userCountry = /^[A-Z]{2}$/.test(raw) && raw !== 'ZZ' ? raw : 'KE';
  return { userCountry };
}

// GET /mypinio/offers — always fetches US surveys (most inventory).
// Every user sees all surveys. Eligibility is only enforced at start time.
router.get('/offers', requireAuth, async (req, res) => {
  const userId = res.locals.userId;
  const { userCountry } = detectCountry(req);
  // Always fetch US — highest inventory. Users from any country can see them.
  const apiCountry = 'US';
  const apiLocale = 'en-US';

  try {
    const profileResult = await pool.query(
      `SELECT age, gender, consented_at
       FROM public.user_survey_profiles
       WHERE user_id = $1
       LIMIT 1`,
      [userId]
    );

    if (
      profileResult.rows.length === 0 ||
      !profileResult.rows[0].consented_at
    ) {
      res.status(403).json({
        success: false,
        message: 'Complete your survey profile and provide consent first.'
      });
      return;
    }

    const profile = profileResult.rows[0];

    const surveyResponse = await fetchMyPinioSurveys({
      panelistId: userId,
      profileDetails: {
        age: profile.age,
        gender: profile.gender
      },
      country: apiCountry,
      locale: apiLocale
    });

    if (surveyResponse.requestStatus !== 'true') {
      console.error('MyPinio rejected the request:', surveyResponse.message);
      res.status(502).json({
        success: false,
        message: 'MyPinio could not retrieve survey offers.'
      });
      return;
    }

    const surveys = Array.isArray(surveyResponse.surveys)
      ? surveyResponse.surveys
      : [];

    const rewardUnitName =
      typeof surveyResponse.rewardUnitName === 'string'
        ? surveyResponse.rewardUnitName
        : null;

    const requestId = randomUUID();
    const db = await pool.connect();

    try {
      await db.query('BEGIN');

      await db.query(
        `INSERT INTO public.survey_offer_requests (
          id, user_id, provider, app_id, country, locale,
          reward_unit_name, has_surveys, survey_count, response_metadata
        ) VALUES ($1, $2, 'mypinio', $3, $4, $5, $6, $7, $8, $9::jsonb)`,
        [
          requestId,
          userId,
          process.env.MYPINIO_APP_ID,
          apiCountry,
          apiLocale,
          rewardUnitName,
          surveys.length > 0,
          surveys.length,
          JSON.stringify({
            requestStatus: surveyResponse.requestStatus,
            hasPartlyQuestions: surveyResponse.hasPartlyQuestions,
            warnings: surveyResponse.warnings ?? []
          })
        ]
      );

      const savedOffers = [];

      for (const survey of surveys) {
        const cpi = Number(survey.cpi);
        const reward = Number(survey.userRewardAmount);

        if (
          typeof survey.surveyId !== 'string' ||
          !survey.surveyId ||
          typeof survey.entryLink !== 'string' ||
          !Number.isFinite(cpi) ||
          cpi < 0 ||
          !Number.isFinite(reward) ||
          reward <= 0 ||
          !rewardUnitName
        ) {
          continue;
        }

        let parsedLink: URL;
        try {
          parsedLink = new URL(survey.entryLink);
        } catch {
          continue;
        }

        if (parsedLink.protocol !== 'https:' || parsedLink.username || parsedLink.password) {
          continue;
        }

        const result = await db.query(
          `INSERT INTO public.survey_offers (
            request_id, user_id, provider_survey_id, entry_link,
            publisher_cpi_usd, user_reward_amount, reward_unit_name,
            length_minutes, incidence_rate, category, offer_metadata
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
          RETURNING id, user_reward_amount, reward_unit_name, length_minutes, category, publisher_cpi_usd`,
          [
            requestId, userId, survey.surveyId, survey.entryLink,
            cpi, reward, rewardUnitName,
            survey.loi ?? null, survey.ir ?? null,
            survey.category ?? null, JSON.stringify({})
          ]
        );

        const offer = result.rows[0];

        savedOffers.push({
          id: offer.id,
          title: typeof offer.category === 'string' && offer.category.trim()
            ? `${offer.category.trim()} survey`
            : 'Survey opportunity',
          category: offer.category,
          estimatedMinutes: offer.length_minutes === null ? null : Number(offer.length_minutes),
          rewardAmount: Number(offer.user_reward_amount),
          rewardUnit: offer.reward_unit_name,
          cpiUsd: Number(offer.publisher_cpi_usd),
          surveyCountry: apiCountry,
          userCountry,
          // Eligible if user is in the same country the surveys were fetched for.
          // apiCountry may differ from userCountry when user is in an unsupported market.
          // Always eligible on the card — start route enforces country check
          eligible: true
        });
      }

      await db.query('COMMIT');

      res.status(200).json({
        success: true,
        hasSurveys: savedOffers.length > 0,
        offers: savedOffers,
        message: savedOffers.length > 0
          ? 'Survey offers retrieved successfully.'
          : 'No matching surveys are available right now.'
      });
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  } catch (error) {
    console.error('MyPinio offers error:', error);
    res.status(502).json({
      success: false,
      message: 'Unable to retrieve survey offers right now.'
    });
  }
});

// POST /mypinio/offers/:offerId/start — country verification + proxy detection required to start.
router.post('/offers/:offerId/start', detectProxy, verifyCountry, requireAuth, async (req, res) => {
  const userId = res.locals.userId;

  // Block VPN/proxy users from starting surveys
  if (res.locals.proxyDetected) {
    res.status(403).json({
      success: false,
      code: 'vpn_detected',
      message: 'A VPN or proxy was detected on your connection. Disable it and try again. Survey providers require your real location to match survey targeting.'
    });
    return;
  }

  const validation = z.string().uuid().safeParse(req.params.offerId);

  if (!validation.success) {
    res.status(400).json({ success: false, message: 'Invalid survey offer.' });
    return;
  }

  try {
    const offerResult = await pool.query(
      `SELECT
         o.id, o.provider_survey_id, o.publisher_cpi_usd,
         o.user_reward_amount, o.reward_unit_name,
         r.country, r.locale, p.age, p.gender
       FROM public.survey_offers o
       INNER JOIN public.survey_offer_requests r ON r.id = o.request_id AND r.user_id = o.user_id
       INNER JOIN public.user_survey_profiles p ON p.user_id = o.user_id
       WHERE o.id = $1 AND o.user_id = $2
         AND r.provider = 'mypinio' AND p.consented_at IS NOT NULL
       LIMIT 1`,
      [validation.data, userId]
    );

    if (offerResult.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: 'Survey offer not found or survey consent is required.'
      });
      return;
    }

    const offer = offerResult.rows[0];
    const currentCountry = res.locals.country as string;

    // User is not in the survey's target country — tell them clearly.
    if (currentCountry !== offer.country) {
      res.status(403).json({
        success: false,
        code: 'not_eligible',
        surveyCountry: offer.country,
        userCountry: currentCountry,
        message: `This survey is only available to residents of ${countryLabel(offer.country)}. You are currently in ${countryLabel(currentCountry)} and are not eligible to start it.`
      });
      return;
    }

    const subId1 = randomUUID();

    const providerResponse = await fetchMyPinioSurveys({
      panelistId: userId,
      profileDetails: { age: offer.age, gender: offer.gender },
      country: offer.country,
      locale: offer.locale,
      surveyId: offer.provider_survey_id,
      subId1
    });

    if (providerResponse.requestStatus !== 'true') {
      res.status(502).json({
        success: false,
        message: 'This survey could not be started. Please try another.'
      });
      return;
    }

    const survey = Array.isArray(providerResponse.surveys)
      ? providerResponse.surveys.find(item => item.surveyId === offer.provider_survey_id)
      : undefined;

    if (
      !survey ||
      typeof survey.entryLink !== 'string' ||
      !Number.isFinite(Number(survey.cpi)) ||
      !Number.isFinite(Number(survey.userRewardAmount))
    ) {
      res.status(502).json({
        success: false,
        message: 'MyPinio returned an invalid survey response.'
      });
      return;
    }

    if (
      Number(survey.cpi).toFixed(6) !== Number(offer.publisher_cpi_usd).toFixed(6) ||
      Number(survey.userRewardAmount).toFixed(6) !== Number(offer.user_reward_amount).toFixed(6) ||
      providerResponse.rewardUnitName !== offer.reward_unit_name
    ) {
      console.error('MyPinio survey financial snapshot mismatch.');
      res.status(502).json({
        success: false,
        message: 'This survey offer has changed. Please refresh your opportunities.'
      });
      return;
    }

    let entryLink: URL;
    try {
      entryLink = new URL(survey.entryLink);
    } catch {
      res.status(502).json({ success: false, message: 'MyPinio returned an invalid survey link.' });
      return;
    }

    if (entryLink.protocol !== 'https:' || entryLink.username || entryLink.password) {
      res.status(502).json({ success: false, message: 'MyPinio returned an unsafe survey link.' });
      return;
    }

    const sessionId = randomUUID();

    await pool.query(
      `INSERT INTO public.survey_sessions (
         id, user_id, offer_id, provider, provider_survey_id, sub_id_1,
         status, publisher_cpi_usd, user_reward_amount, reward_unit_name
       ) VALUES ($1, $2, $3, 'mypinio', $4, $5, 'started', $6, $7, $8)`,
      [
        sessionId, userId, offer.id, offer.provider_survey_id, subId1,
        offer.publisher_cpi_usd, offer.user_reward_amount, offer.reward_unit_name
      ]
    );

    res.status(200).json({ success: true, sessionId, entryLink: entryLink.toString() });
  } catch (error) {
    console.error('MyPinio survey start error:', error);
    res.status(502).json({ success: false, message: 'Unable to start this survey right now.' });
  }
});

export default router;
