import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';

const router = Router();

const schema = z.object({
  token:    z.string().min(1),
  username: z.string().min(1).max(24),
});

// GET /api/bootstrap/admin?token=...
// Lists all registered usernames so you can identify your account.
// Returns 404 if BOOTSTRAP_TOKEN not set or token wrong.
router.get('/', async (req, res) => {
  const bootstrapToken = process.env.BOOTSTRAP_TOKEN;
  if (!bootstrapToken || req.query.token !== bootstrapToken) {
    res.status(404).json({ success: false, message: 'Endpoint not found' });
    return;
  }
  try {
    const result = await pool.query(
      `SELECT username, display_name, created_at, account_status
       FROM public.users
       ORDER BY created_at ASC`
    );
    res.json({ success: true, users: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Query failed.' });
  }
});

// POST /api/bootstrap/admin
//
// Security model:
//   1. BOOTSTRAP_TOKEN env var must be set — if not set, always 404.
//   2. Request token must match exactly — wrong token = 404 (not 403).
//   3. Only works when zero admins exist — prevents re-use after setup.
//   4. To permanently disable: delete BOOTSTRAP_TOKEN from Render env vars.
//
// This endpoint is intentionally indistinguishable from "not found"
// to anyone who doesn't already know the token.

router.post('/', async (req, res) => {
  const bootstrapToken = process.env.BOOTSTRAP_TOKEN;

  // If env var not set, look like any other 404.
  if (!bootstrapToken) {
    res.status(404).json({ success: false, message: 'Endpoint not found' });
    return;
  }

  const parsed = schema.safeParse(req.body);

  // Wrong token or bad body — always 404, never reveal why.
  if (!parsed.success || parsed.data.token !== bootstrapToken) {
    res.status(404).json({ success: false, message: 'Endpoint not found' });
    return;
  }

  const { username } = parsed.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock to prevent races.
    await client.query('SELECT pg_advisory_xact_lock(914201)');

    // Abort if any admin already exists — one-time use only.
    const existing = await client.query(
      `SELECT 1 FROM public.user_roles
       WHERE role_name = 'admin' AND revoked_at IS NULL
       LIMIT 1`
    );

    if (existing.rows.length > 0) {
      await client.query('ROLLBACK');
      // Still 404 — don't reveal that admins exist.
      res.status(404).json({ success: false, message: 'Endpoint not found' });
      return;
    }

    // Find the target user.
    const userResult = await client.query(
      `SELECT id, username, display_name
       FROM public.users
       WHERE username = $1
         AND account_status = 'active'
       FOR UPDATE`,
      [username.toLowerCase().trim()]
    );

    if (userResult.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'User not found.' });
      return;
    }

    const user = userResult.rows[0];

    // Grant admin — granted_by is NULL for bootstrap (self-grant).
    await client.query(
      `INSERT INTO public.user_roles (user_id, role_name, granted_by, grant_reason)
       VALUES ($1, 'admin', NULL, 'Bootstrap: initial administrator setup')`,
      [user.id]
    );

    // Audit record — actor_user_id NULL = system bootstrap.
    await client.query(
      `INSERT INTO public.admin_role_audit
         (target_user_id, actor_user_id, role_name, action, reason)
       VALUES ($1, NULL, 'admin', 'granted', 'Bootstrap: initial administrator setup')`,
      [user.id]
    );

    await client.query('COMMIT');

    console.log(`[bootstrap] Admin role granted to @${user.username} (${user.id})`);

    res.status(200).json({
      success: true,
      message: `Admin role granted to @${user.username}. Remove BOOTSTRAP_TOKEN from your environment variables now.`,
      user: { id: user.id, username: user.username, displayName: user.display_name },
    });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('[bootstrap] Admin grant error:', error);
    res.status(500).json({ success: false, message: 'Bootstrap failed.' });
  } finally {
    client.release();
  }
});

export default router;
