import type { RequestHandler } from 'express';
import { pool } from '../db.js';
import requireAuth from './requireAuth.js';

const requireAdmin: RequestHandler = (req, res, next) => {
  requireAuth(req, res, async () => {
    try {
      const userId = res.locals.userId;

      if (typeof userId !== 'string') {
        res.status(401).json({
          success: false,
          message: 'Authentication required.'
        });
        return;
      }

      const result = await pool.query(
        `SELECT 1
         FROM public.user_roles
         WHERE user_id = $1
           AND role_name = 'admin'
           AND revoked_at IS NULL
         LIMIT 1`,
        [userId]
      );

      if (result.rows.length === 0) {
        res.status(403).json({
          success: false,
          message: 'Administrator access required.'
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Administrator authorization error:', error);

      res.status(500).json({
        success: false,
        message: 'Unable to verify administrator permissions.'
      });
    }
  });
};

export default requireAdmin;