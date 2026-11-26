import { Router } from 'express';
import { z } from 'zod';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';
import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
  WebAuthnCredential
} from '@simplewebauthn/server';
import { pool } from '../db.js';
import {
  createHash,
  randomBytes,
  randomUUID
} from 'node:crypto';

const router = Router();

const RP_NAME = process.env.WEBAUTHN_RP_NAME || 'Avenza';
const RP_ID = process.env.WEBAUTHN_RP_ID || 'localhost';
const ORIGIN = process.env.WEBAUTHN_ORIGIN || 'http://localhost:5173';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const DEVICE_COOKIE = 'avenza_device';
const SESSION_COOKIE = 'avenza_session';

const REGISTRATION_EXPIRY_MINUTES = 10;
const SESSION_DURATION_DAYS = 7;

const registerSchema = z.object({
  username: z.string().trim().toLowerCase()
    .regex(/^[a-z0-9_]{3,24}$/),
  displayName: z.string().trim().min(1).max(60)
});

const verifySchema = z.object({
  pendingId: z.string().uuid(),
  response: z.unknown()
});

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function setDeviceCookie(res: any, token: string): void {
  res.cookie(DEVICE_COOKIE, token, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: 'lax',
    path: '/',
    maxAge: 365 * 24 * 60 * 60 * 1000
  });
}

function setSessionCookie(res: any, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000
  });
}

/**
 * STEP 1: Generate passkey registration options.
 */
router.post('/register/options', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: 'Invalid username or display name.'
    });
  }

  const { username, displayName } = parsed.data;

  let deviceToken = req.cookies?.[DEVICE_COOKIE];

  if (
    typeof deviceToken !== 'string' ||
    !/^[a-f0-9]{64}$/.test(deviceToken)
  ) {
    deviceToken = randomBytes(32).toString('hex');
    setDeviceCookie(res, deviceToken);
  }

  const deviceTokenHash = hash(deviceToken);

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Remove expired pending registrations.
    await client.query(`
      DELETE FROM public.pending_passkey_registrations
      WHERE expires_at <= NOW()
    `);

    // Check reserved usernames.
    const reserved = await client.query(
      `SELECT 1 FROM public.reserved_usernames
       WHERE username = $1`,
      [username]
    );

    if (reserved.rowCount) {
      await client.query('ROLLBACK');

      return res.status(409).json({
        success: false,
        message: 'This username is unavailable.'
      });
    }

    // Check existing accounts.
    const existingUser = await client.query(
      `SELECT 1 FROM public.users
       WHERE LOWER(username) = $1`,
      [username]
    );

    if (existingUser.rowCount) {
      await client.query('ROLLBACK');

      return res.status(409).json({
        success: false,
        message: 'This username is already taken.'
      });
    }

    // Prevent a browser installation from creating another account.
    const existingDevice = await client.query(
      `SELECT 1 FROM public.user_devices
       WHERE device_token_hash = $1`,
      [deviceTokenHash]
    );

    if (existingDevice.rowCount) {
      await client.query('ROLLBACK');

      return res.status(409).json({
        success: false,
        message: 'This browser has already been used to register an account.'
      });
    }

    // Remove an earlier unfinished registration from this browser.
    await client.query(
      `DELETE FROM public.pending_passkey_registrations
       WHERE device_token_hash = $1`,
      [deviceTokenHash]
    );

    const pendingId = randomUUID();
    const userHandle = randomUUID();

    const userID = Buffer.from(
      userHandle.replace(/-/g, ''),
      'hex'
    );

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: RP_ID,
      userID,
      userName: username,
      userDisplayName: displayName,
      attestationType: 'none',
      timeout: 60000,
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required'
      }
    });

    await client.query(
      `INSERT INTO public.pending_passkey_registrations (
        id,
        username,
        display_name,
        user_handle,
        challenge,
        expires_at,
        device_token_hash
      )
      VALUES ($1, $2, $3, $4, $5,
        NOW() + INTERVAL '${REGISTRATION_EXPIRY_MINUTES} minutes',
        $6)`,
      [
        pendingId,
        username,
        displayName,
        userHandle,
        options.challenge,
        deviceTokenHash
      ]
    );

    await client.query('COMMIT');

    return res.status(200).json({
      success: true,
      pendingId,
      options
    });

  } catch (error) {
    await client.query('ROLLBACK');

    console.error('Registration options error:', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to start registration. Please try again.'
    });

  } finally {
    client.release();
  }
});

/**
 * STEP 2: Verify passkey and create the account.
 */
router.post('/register/verify', async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: 'Invalid registration verification request.'
    });
  }

  const { pendingId, response } = parsed.data;

  const deviceToken = req.cookies?.[DEVICE_COOKIE];

  if (
    typeof deviceToken !== 'string' ||
    !/^[a-f0-9]{64}$/.test(deviceToken)
  ) {
    return res.status(401).json({
      success: false,
      message: 'Registration session expired. Start again.'
    });
  }

  const deviceTokenHash = hash(deviceToken);

  const client = await pool.connect();

  try {
    const pendingResult = await client.query(
      `SELECT *
       FROM public.pending_passkey_registrations
       WHERE id = $1
         AND device_token_hash = $2
         AND used_at IS NULL
         AND expires_at > NOW()`,
      [pendingId, deviceTokenHash]
    );

    if (!pendingResult.rowCount) {
      return res.status(400).json({
        success: false,
        message: 'Registration expired or invalid. Start again.'
      });
    }

    const pending = pendingResult.rows[0];

    let verification;

    try {
      verification = await verifyRegistrationResponse({
        response: response as RegistrationResponseJSON,
        expectedChallenge: pending.challenge,
        expectedOrigin: ORIGIN,
        expectedRPID: RP_ID,
        requireUserPresence: true,
        requireUserVerification: true
      });
    } catch {
      return res.status(400).json({
        success: false,
        message: 'Passkey verification failed.'
      });
    }

    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({
        success: false,
        message: 'Passkey could not be verified.'
      });
    }

    const credential = verification.registrationInfo.credential;

    const userId = randomUUID();

    const sessionToken = randomBytes(32).toString('hex');
    const sessionTokenHash = hash(sessionToken);

    const userAgent = req.get('user-agent')?.slice(0, 512) || null;
    const ipAddress = req.ip || null;

    await client.query('BEGIN');

    // Atomically consume the pending registration.
    const consumed = await client.query(
      `UPDATE public.pending_passkey_registrations
       SET used_at = NOW()
       WHERE id = $1
         AND device_token_hash = $2
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING username, display_name`,
      [pendingId, deviceTokenHash]
    );

    if (!consumed.rowCount) {
      await client.query('ROLLBACK');

      return res.status(409).json({
        success: false,
        message: 'Registration has expired or already been used.'
      });
    }

    // Create the account only after successful passkey verification.
    await client.query(
      `INSERT INTO public.users (
        id,
        username,
        display_name,
        account_status
      )
      VALUES ($1, $2, $3, 'active')`,
      [
        userId,
        pending.username,
        pending.display_name
      ]
    );

    // Store the verified public-key credential.
    await client.query(
      `INSERT INTO public.passkey_credentials (
        user_id,
        credential_id,
        public_key,
        counter,
        transports,
        device_type,
        backed_up
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        userId,
        credential.id,
        Buffer.from(credential.publicKey),
        credential.counter,
        credential.transports || [],
        verification.registrationInfo.credentialDeviceType,
        verification.registrationInfo.credentialBackedUp
      ]
    );

    // Record the browser installation.
    await client.query(
      `INSERT INTO public.user_devices (
        user_id,
        device_token_hash,
        ip_address,
        user_agent
      )
      VALUES ($1, $2, $3, $4)`,
      [
        userId,
        deviceTokenHash,
        ipAddress,
        userAgent
      ]
    );

    // Store only a hash of the session token.
    await client.query(
      `INSERT INTO public.user_sessions (
        user_id,
        session_token_hash,
        expires_at,
        ip_address,
        user_agent
      )
      VALUES (
        $1,
        $2,
        NOW() + INTERVAL '${SESSION_DURATION_DAYS} days',
        $3,
        $4
      )`,
      [
        userId,
        sessionTokenHash,
        ipAddress,
        userAgent
      ]
    );

    // Record the security event.
    await client.query(
      `INSERT INTO public.security_events (
        user_id,
        event_type,
        metadata,
        ip_address,
        user_agent
      )
      VALUES ($1, 'account_registered', $2, $3, $4)`,
      [
        userId,
        JSON.stringify({
          authentication: 'passkey',
          deviceType: verification.registrationInfo.credentialDeviceType,
          backedUp: verification.registrationInfo.credentialBackedUp
        }),
        ipAddress,
        userAgent
      ]
    );

    await client.query('COMMIT');

    setSessionCookie(res, sessionToken);

    return res.status(201).json({
      success: true,
      message: 'Your Avenza account has been created.',
      user: {
        id: userId,
        username: pending.username,
        displayName: pending.display_name
      }
    });

  } catch (error) {
    await client.query('ROLLBACK');

    console.error('Registration verification error:', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to complete registration. Please try again.'
    });

  } finally {
    client.release();
  }
});


/**
 * STEP 3: Generate passkey authentication options.
 *
 * The response is deliberately generic so username existence
 * is not disclosed by this endpoint.
 */
const loginOptionsSchema = z.object({
  username: z.string().trim().toLowerCase()
    .regex(/^[a-z0-9_]{3,24}$/)
});

const loginVerifySchema = z.object({
  challengeId: z.string().uuid(),
  response: z.unknown()
});

const LOGIN_CHALLENGE_EXPIRY_MINUTES = 5;

router.post('/login/options', async (req, res) => {
  const parsed = loginOptionsSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: 'Unable to start sign-in.'
    });
  }

  const client = await pool.connect();

  try {
    const userResult = await client.query(
      `SELECT id, username, display_name
       FROM public.users
       WHERE LOWER(username) = $1
         AND account_status = 'active'
       LIMIT 1`,
      [parsed.data.username]
    );

    const user = userResult.rows[0] || null;

    let credentials: {
      credential_id: string;
      transports: string[];
    }[] = [];

    if (user) {
      const credentialResult = await client.query(
        `SELECT credential_id, transports
         FROM public.passkey_credentials
         WHERE user_id = $1`,
        [user.id]
      );

      credentials = credentialResult.rows;
    }

    const options = await generateAuthenticationOptions({
      rpID: RP_ID,
      timeout: 60000,
      userVerification: 'required',
      ...(credentials.length > 0
        ? {
            allowCredentials: credentials.map((credential) => ({
              id: credential.credential_id,
              transports: credential.transports
            }))
          }
        : {})
    });

    const challengeId = randomUUID();

    await client.query(
      `DELETE FROM public.webauthn_challenges
       WHERE expires_at <= NOW()
          OR used_at IS NOT NULL`,
    );

    await client.query(
      `INSERT INTO public.webauthn_challenges (
        id,
        user_id,
        challenge,
        purpose,
        expires_at
      )
      VALUES (
        $1,
        $2,
        $3,
        'authentication',
        NOW() + INTERVAL '${LOGIN_CHALLENGE_EXPIRY_MINUTES} minutes'
      )`,
      [
        challengeId,
        user?.id || null,
        options.challenge
      ]
    );

    return res.status(200).json({
      success: true,
      challengeId,
      options
    });

  } catch (error) {
    console.error('Login options error:', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to start sign-in. Please try again.'
    });

  } finally {
    client.release();
  }
});


/**
 * STEP 4: Verify passkey authentication and create a session.
 */
router.post('/login/verify', async (req, res) => {
  const parsed = loginVerifySchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: 'Invalid sign-in verification request.'
    });
  }

  const { challengeId, response } = parsed.data;

  const credentialId = (
    response as { id?: unknown } | null
  )?.id;

  if (
    typeof credentialId !== 'string' ||
    credentialId.length < 1 ||
    credentialId.length > 1024
  ) {
    return res.status(400).json({
      success: false,
      message: 'Passkey authentication failed.'
    });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    /*
     * Lock the challenge, account and credential.
     * This prevents concurrent requests from consuming
     * the same challenge or updating the same counter.
     */
    const result = await client.query(
      `SELECT
         wc.id AS challenge_id,
         wc.challenge,
         u.id AS user_id,
         u.username,
         u.display_name,
         u.account_status,
         pc.credential_id,
         pc.public_key,
         pc.counter,
         pc.transports,
         pc.device_type,
         pc.backed_up
       FROM public.webauthn_challenges wc
       JOIN public.users u
         ON u.id = wc.user_id
       JOIN public.passkey_credentials pc
         ON pc.user_id = u.id
       WHERE wc.id = $1
         AND wc.purpose = 'authentication'
         AND wc.used_at IS NULL
         AND wc.expires_at > NOW()
         AND pc.credential_id = $2
         AND u.account_status = 'active'
       FOR UPDATE OF wc, u, pc`,
      [challengeId, credentialId]
    );

    if (!result.rowCount) {
      await client.query('ROLLBACK');

      return res.status(401).json({
        success: false,
        message: 'Passkey authentication failed. Please try again.'
      });
    }

    const record = result.rows[0];

    const credential: WebAuthnCredential = {
      id: record.credential_id,
      publicKey: Buffer.from(record.public_key),
      counter: Number(record.counter),
      transports: record.transports || []
    };

    let verification;

    try {
      verification = await verifyAuthenticationResponse({
        response: response as AuthenticationResponseJSON,
        expectedChallenge: record.challenge,
        expectedOrigin: ORIGIN,
        expectedRPID: RP_ID,
        credential,
        requireUserVerification: true
      });
    } catch {
      await client.query('ROLLBACK');

      return res.status(401).json({
        success: false,
        message: 'Passkey authentication failed. Please try again.'
      });
    }

    if (!verification.verified) {
      await client.query('ROLLBACK');

      return res.status(401).json({
        success: false,
        message: 'Passkey authentication failed. Please try again.'
      });
    }

    // Consume the challenge exactly once.
    const consumed = await client.query(
      `UPDATE public.webauthn_challenges
       SET used_at = NOW()
       WHERE id = $1
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING id`,
      [challengeId]
    );

    if (!consumed.rowCount) {
      await client.query('ROLLBACK');

      return res.status(401).json({
        success: false,
        message: 'Sign-in challenge expired or already used.'
      });
    }

    // Persist the new authenticator counter.
    await client.query(
      `UPDATE public.passkey_credentials
       SET counter = $1,
           last_used_at = NOW(),
           device_type = $2,
           backed_up = $3
       WHERE credential_id = $4`,
      [
        verification.authenticationInfo.newCounter,
        verification.authenticationInfo.credentialDeviceType,
        verification.authenticationInfo.credentialBackedUp,
        record.credential_id
      ]
    );

    const sessionToken = randomBytes(32).toString('hex');
    const sessionTokenHash = hash(sessionToken);

    const userAgent = req.get('user-agent')?.slice(0, 512) || null;
    const ipAddress = req.ip || null;

    // Store only the hash of the session token.
    await client.query(
      `INSERT INTO public.user_sessions (
        user_id,
        session_token_hash,
        expires_at,
        ip_address,
        user_agent
      )
      VALUES (
        $1,
        $2,
        NOW() + INTERVAL '${SESSION_DURATION_DAYS} days',
        $3,
        $4
      )`,
      [
        record.user_id,
        sessionTokenHash,
        ipAddress,
        userAgent
      ]
    );

    // Record successful passkey authentication.
    await client.query(
      `INSERT INTO public.security_events (
        user_id,
        event_type,
        metadata,
        ip_address,
        user_agent
      )
      VALUES ($1, 'passkey_login', $2, $3, $4)`,
      [
        record.user_id,
        JSON.stringify({
          authentication: 'passkey',
          credentialDeviceType:
            verification.authenticationInfo.credentialDeviceType,
          credentialBackedUp:
            verification.authenticationInfo.credentialBackedUp,
          userVerified:
            verification.authenticationInfo.userVerified
        }),
        ipAddress,
        userAgent
      ]
    );

    await client.query('COMMIT');

    setSessionCookie(res, sessionToken);

    return res.status(200).json({
      success: true,
      message: 'Signed in successfully.',
      user: {
        id: record.user_id,
        username: record.username,
        displayName: record.display_name
      }
    });

  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('Login transaction rollback error:', rollbackError);
    }

    console.error('Login verification error:', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to complete sign-in. Please try again.'
    });

  } finally {
    client.release();
  }
});


export default router;