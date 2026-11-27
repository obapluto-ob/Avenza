import { Router, type Response } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';

import { pool } from '../db.js';
import requireAdmin from '../middleware/requireAdmin.js';

const router = Router();

const userIdSchema = z.string().uuid();

const reasonSchema = z.object({
  reason: z.string().trim().min(5).max(500)
});

const listSchema = z.coerce.number().int().min(1).max(100);

// Shared transaction lock for administrator role changes.
const ADMIN_LOCK_ID = 914201;

// Get authenticated administrator ID.
function getActorId(res: Response): string | null {
  const userId = res.locals.userId;

  return typeof userId === 'string' ? userId : null;
}

// Revalidate administrator authorization inside a transaction.
async function verifyActiveAdministrator(
  client: PoolClient,
  actorId: string
): Promise<boolean> {
  const result = await client.query(
    `SELECT id
     FROM public.user_roles
     WHERE user_id = $1
       AND role_name = 'admin'
       AND revoked_at IS NULL
     FOR SHARE`,
    [actorId]
  );

  return result.rows.length > 0;
}

// All administrator endpoints require an authenticated administrator.
router.use(requireAdmin);


// =========================================================
// LIST ACTIVE ADMINISTRATORS
// GET /api/admin/users
// =========================================================

router.get('/users', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         ur.id AS role_id,
         u.id AS user_id,
         u.username,
         u.display_name,
         ur.granted_at,
         ur.grant_reason
       FROM public.user_roles ur
       JOIN public.users u
         ON u.id = ur.user_id
       WHERE ur.role_name = 'admin'
         AND ur.revoked_at IS NULL
       ORDER BY ur.granted_at ASC`
    );

    res.json({
      success: true,
      administrators: result.rows
    });
  } catch (error) {
    console.error('Administrator listing error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to retrieve administrators.'
    });
  }
});


// =========================================================
// ADMINISTRATOR AUDIT HISTORY
// GET /api/admin/audit
// =========================================================

router.get('/audit', async (req, res) => {
  const parsedLimit = listSchema.safeParse(
    req.query.limit ?? 50
  );

  if (!parsedLimit.success) {
    res.status(400).json({
      success: false,
      message: 'Invalid audit history limit.'
    });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT
         a.id,
         a.action,
         a.reason,
         a.created_at,
         a.target_user_id,
         target.username AS target_username,
         target.display_name AS target_display_name,
         a.actor_user_id,
         actor.username AS actor_username,
         actor.display_name AS actor_display_name
       FROM public.admin_role_audit a
       JOIN public.users target
         ON target.id = a.target_user_id
       LEFT JOIN public.users actor
         ON actor.id = a.actor_user_id
       WHERE a.role_name = 'admin'
       ORDER BY a.created_at DESC
       LIMIT $1`,
      [parsedLimit.data]
    );

    res.json({
      success: true,
      audit: result.rows
    });
  } catch (error) {
    console.error('Administrator audit retrieval error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to retrieve administrator audit history.'
    });
  }
});


// =========================================================
// GRANT ADMINISTRATOR ACCESS
// POST /api/admin/users/:userId/grant
// =========================================================

router.post('/users/:userId/grant', async (req, res) => {
  const parsedUserId = userIdSchema.safeParse(
    req.params.userId
  );

  const parsedBody = reasonSchema.safeParse(req.body);

  if (!parsedUserId.success || !parsedBody.success) {
    res.status(400).json({
      success: false,
      message:
        'Provide a valid user ID and a reason between 5 and 500 characters.'
    });
    return;
  }

  const actorId = getActorId(res);

  if (!actorId) {
    res.status(401).json({
      success: false,
      message: 'Authentication required.'
    });
    return;
  }

  const targetUserId = parsedUserId.data;
  const { reason } = parsedBody.data;

  const client = await pool.connect();

  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    // Serialize administrator role changes.
    await client.query(
      'SELECT pg_advisory_xact_lock($1)',
      [ADMIN_LOCK_ID]
    );

    // Recheck that the actor is still an administrator.
    const actorIsAdmin = await verifyActiveAdministrator(
      client,
      actorId
    );

    if (!actorIsAdmin) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      res.status(403).json({
        success: false,
        message: 'Administrator access is no longer active.'
      });
      return;
    }

    // Only active users can become administrators.
    const target = await client.query(
      `SELECT id
       FROM public.users
       WHERE id = $1
         AND account_status = 'active'
       FOR UPDATE`,
      [targetUserId]
    );

    if (target.rows.length === 0) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      res.status(404).json({
        success: false,
        message: 'Active target user not found.'
      });
      return;
    }

    // Prevent duplicate active administrator roles.
    const existingRole = await client.query(
      `SELECT id
       FROM public.user_roles
       WHERE user_id = $1
         AND role_name = 'admin'
         AND revoked_at IS NULL`,
      [targetUserId]
    );

    if (existingRole.rows.length > 0) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      res.status(409).json({
        success: false,
        message: 'This user is already an administrator.'
      });
      return;
    }

    // Create administrator role.
    await client.query(
      `INSERT INTO public.user_roles (
         user_id,
         role_name,
         granted_by,
         grant_reason
       )
       VALUES ($1, 'admin', $2, $3)`,
      [targetUserId, actorId, reason]
    );

    // Record the action permanently.
    await client.query(
      `INSERT INTO public.admin_role_audit (
         target_user_id,
         actor_user_id,
         role_name,
         action,
         reason
       )
       VALUES ($1, $2, 'admin', 'granted', $3)`,
      [targetUserId, actorId, reason]
    );

    await client.query('COMMIT');
    transactionStarted = false;

    res.status(201).json({
      success: true,
      message: 'Administrator access granted.'
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Administrator grant rollback error:', rollbackError);
      }
    }

    console.error('Administrator grant error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to grant administrator access.'
    });
  } finally {
    client.release();
  }
});


// =========================================================
// REVOKE ADMINISTRATOR ACCESS
// POST /api/admin/users/:userId/revoke
// =========================================================

router.post('/users/:userId/revoke', async (req, res) => {
  const parsedUserId = userIdSchema.safeParse(
    req.params.userId
  );

  const parsedBody = reasonSchema.safeParse(req.body);

  if (!parsedUserId.success || !parsedBody.success) {
    res.status(400).json({
      success: false,
      message:
        'Provide a valid user ID and a reason between 5 and 500 characters.'
    });
    return;
  }

  const actorId = getActorId(res);

  if (!actorId) {
    res.status(401).json({
      success: false,
      message: 'Authentication required.'
    });
    return;
  }

  const targetUserId = parsedUserId.data;
  const { reason } = parsedBody.data;

  // Prevent an administrator from removing themselves.
  if (targetUserId === actorId) {
    res.status(409).json({
      success: false,
      message: 'You cannot revoke your own administrator access.'
    });
    return;
  }

  const client = await pool.connect();

  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    // Serialize administrator role changes.
    await client.query(
      'SELECT pg_advisory_xact_lock($1)',
      [ADMIN_LOCK_ID]
    );

    // Recheck that the actor is still an administrator.
    const actorIsAdmin = await verifyActiveAdministrator(
      client,
      actorId
    );

    if (!actorIsAdmin) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      res.status(403).json({
        success: false,
        message: 'Administrator access is no longer active.'
      });
      return;
    }

    // Find the target's active administrator role.
    const targetRole = await client.query(
      `SELECT id
       FROM public.user_roles
       WHERE user_id = $1
         AND role_name = 'admin'
         AND revoked_at IS NULL
       FOR UPDATE`,
      [targetUserId]
    );

    if (targetRole.rows.length === 0) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      res.status(404).json({
        success: false,
        message: 'Active administrator role not found.'
      });
      return;
    }

    // Count active administrators.
    const adminCount = await client.query(
      `SELECT COUNT(*)::integer AS total
       FROM public.user_roles
       WHERE role_name = 'admin'
         AND revoked_at IS NULL`
    );

    if (adminCount.rows[0].total <= 1) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      res.status(409).json({
        success: false,
        message: 'The last active administrator cannot be removed.'
      });
      return;
    }

    // Revoke the role.
    await client.query(
      `UPDATE public.user_roles
       SET revoked_by = $1,
           revoked_at = NOW()
       WHERE id = $2`,
      [actorId, targetRole.rows[0].id]
    );

    // Permanently record the revocation.
    await client.query(
      `INSERT INTO public.admin_role_audit (
         target_user_id,
         actor_user_id,
         role_name,
         action,
         reason
       )
       VALUES ($1, $2, 'admin', 'revoked', $3)`,
      [targetUserId, actorId, reason]
    );

    await client.query('COMMIT');
    transactionStarted = false;

    res.json({
      success: true,
      message: 'Administrator access revoked.'
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Administrator revocation rollback error:', rollbackError);
      }
    }

    console.error('Administrator revocation error:', error);

    res.status(500).json({
      success: false,
      message: 'Unable to revoke administrator access.'
    });
  } finally {
    client.release();
  }
});

export default router;