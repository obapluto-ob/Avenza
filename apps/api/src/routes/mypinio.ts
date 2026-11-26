import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { pool } from '../db.js';
import requireAuth from '../middleware/requireAuth.js';
import { fetchMyPinioSurveys } from '../integrations/mypinio/client.js';

const router = Router();

router.get('/offers', requireAuth, async (_req, res) => {
  const userId = res.locals.userId;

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
      country: 'KE',
      locale: 'en-KE'
    });

    if (surveyResponse.requestStatus !== 'true') {
      console.error(
        'MyPinio rejected the request:',
        surveyResponse.message
      );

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
          id,
          user_id,
          provider,
          app_id,
          country,
          locale,
          reward_unit_name,
          has_surveys,
          survey_count,
          response_metadata
        )
        VALUES (
          $1, $2, 'mypinio', $3, 'KE', 'en-KE',
          $4, $5, $6, $7::jsonb
        )`,
        [
          requestId,
          userId,
          process.env.MYPINIO_APP_ID,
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

        if (
          parsedLink.protocol !== 'https:' ||
          parsedLink.username ||
          parsedLink.password
        ) {
          continue;
        }

        const result = await db.query(
          `INSERT INTO public.survey_offers (
            request_id,
            user_id,
            provider_survey_id,
            entry_link,
            publisher_cpi_usd,
            user_reward_amount,
            reward_unit_name,
            length_minutes,
            incidence_rate,
            category,
            offer_metadata
          )
          VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, $11::jsonb
          )
          RETURNING
            id,
            provider_survey_id,
            entry_link,
            publisher_cpi_usd,
            user_reward_amount,
            reward_unit_name,
            length_minutes,
            incidence_rate,
            category`,
          [
            requestId,
            userId,
            survey.surveyId,
            survey.entryLink,
            cpi,
            reward,
            rewardUnitName,
            survey.loi ?? null,
            survey.ir ?? null,
            survey.category ?? null,
            JSON.stringify({})
          ]
        );

        savedOffers.push(result.rows[0]);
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

export default router;