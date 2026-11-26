import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import requireAuth from '../middleware/requireAuth.js';

const router = Router();

const profileSchema = z.object({
  age: z.number().int().min(18).max(130),
  gender: z.enum(['male', 'female']),
  consent: z.literal(true)
});

router.use(requireAuth);

// Retrieve survey profile
router.get('/', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT age, gender, consented_at, created_at, updated_at
       FROM public.user_survey_profiles
       WHERE user_id = $1`,
      [res.locals.userId]
    );

    res.json({
      success: true,
      profile: result.rows[0] ?? null
    });
  } catch (error) {
    console.error('Survey profile retrieval error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to retrieve survey profile.'
    });
  }
});

// Save profile and record explicit consent
router.put('/', async (req, res) => {
  const validation = profileSchema.safeParse(req.body);

  if (!validation.success) {
    res.status(400).json({
      success: false,
      message: 'Provide a valid age, gender and consent.',
      errors: validation.error.flatten()
    });
    return;
  }

  const { age, gender } = validation.data;

  try {
    const result = await pool.query(
      `INSERT INTO public.user_survey_profiles (
         user_id, age, gender, consented_at
       )
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id)
       DO UPDATE SET
         age = EXCLUDED.age,
         gender = EXCLUDED.gender,
         consented_at = NOW(),
         updated_at = NOW()
       RETURNING age, gender, consented_at`,
      [res.locals.userId, age, gender]
    );

    res.json({
      success: true,
      message: 'Survey profile saved and consent recorded.',
      profile: result.rows[0]
    });
  } catch (error) {
    console.error('Survey profile update error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to save survey profile.'
    });
  }
});

// Withdraw consent and delete survey profile
router.delete('/', async (_req, res) => {
  try {
    await pool.query(
      `DELETE FROM public.user_survey_profiles
       WHERE user_id = $1`,
      [res.locals.userId]
    );

    res.json({
      success: true,
      message: 'Survey profile deleted and consent withdrawn.'
    });
  } catch (error) {
    console.error('Survey profile deletion error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to delete survey profile.'
    });
  }
});

export default router;