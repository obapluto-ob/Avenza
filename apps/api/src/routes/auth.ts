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

// Recovery codes: 8 codes, each 6 words of 4 hex chars = readable
// Format: XXXX-XXXX-XXXX  (12 hex chars, 3 groups)
const RECOVERY_CODE_COUNT = 8;

function generateRecoveryCode(): string {
  const bytes = randomBytes(6);
  const hex = bytes.toString('hex').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

function normalizeRecoveryCode(raw: string): string {
  return raw.replace(/[-\s]/g, '').toUpperCase();
}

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

    // Generate recovery codes and store only their hashes.
    const batchId = randomUUID();
    const plainCodes: string[] = [];

    for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
      const code = generateRecoveryCode();
      plainCodes.push(code);
      const codeHash = hash(normalizeRecoveryCode(code));
      await client.query(
        `INSERT INTO public.account_recovery_codes (
           user_id, batch_id, code_hash
         ) VALUES ($1, $2, $3)`,
        [userId, batchId, codeHash]
      );
    }

    await client.query('COMMIT');

    setSessionCookie(res, sessionToken);

    return res.status(201).json({
      success: true,
      message: 'Your Avenza account has been created.',
      user: {
        id: userId,
        username: pending.username,
        displayName: pending.display_name
      },
      recoveryCodes: plainCodes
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

    // Fetch hasSurveyProfile so the frontend can redirect correctly.
    const profileCheck = await pool.query(
      `SELECT 1 FROM public.user_survey_profiles
       WHERE user_id = $1 AND consented_at IS NOT NULL
       LIMIT 1`,
      [record.user_id]
    );

    return res.status(200).json({
      success: true,
      message: 'Signed in successfully.',
      user: {
        id: record.user_id,
        username: record.username,
        displayName: record.display_name,
        hasSurveyProfile: (profileCheck.rowCount ?? 0) > 0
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


/**
 * RECOVERY STEP 1: Validate a recovery code and get passkey options.
 *
 * The user provides their username + one recovery code.
 * We verify the code, then return WebAuthn registration options
 * so they can register a new passkey on their new device.
 */
const recoveryStartSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/),
  recoveryCode: z.string().min(1).max(20)
});

router.post('/recover/options', async (req, res) => {
  const parsed = recoveryStartSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: 'Provide your username and a recovery code.'
    });
  }

  const { username, recoveryCode } = parsed.data;
  const normalizedCode = normalizeRecoveryCode(recoveryCode);
  const codeHash = hash(normalizedCode);

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const userResult = await client.query(
      `SELECT u.id, u.username, u.display_name
       FROM public.users u
       WHERE LOWER(u.username) = $1
         AND u.account_status = 'active'
       LIMIT 1`,
      [username]
    );

    // Always return the same error to prevent username enumeration.
    const genericError = 'Recovery code is invalid or has already been used.';

    if (!userResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: genericError });
    }

    const user = userResult.rows[0];

    const codeResult = await client.query(
      `SELECT id, batch_id
       FROM public.account_recovery_codes
       WHERE user_id = $1
         AND code_hash = $2
         AND used_at IS NULL
         AND revoked_at IS NULL
       FOR UPDATE
       LIMIT 1`,
      [user.id, codeHash]
    );

    if (!codeResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: genericError });
    }

    const recoveryCodeRow = codeResult.rows[0];

    const pendingId = randomUUID();
    const userHandle = user.id.replace(/-/g, '');
    const userID = Buffer.from(userHandle, 'hex');

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: RP_ID,
      userID,
      userName: user.username,
      userDisplayName: user.display_name,
      attestationType: 'none',
      timeout: 60000,
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required'
      }
    });

    // Store a short-lived recovery challenge.
    await client.query(
      `INSERT INTO public.pending_passkey_registrations (
         id, username, display_name, user_handle,
         challenge, expires_at, device_token_hash
       )
       VALUES ($1, $2, $3, $4, $5,
         NOW() + INTERVAL '10 minutes',
         $6)`,
      [
        pendingId,
        user.username,
        user.display_name,
        user.id,
        options.challenge,
        // Use the recovery code row id as a unique device token hash
        // so the pending registration is tied to this recovery attempt.
        hash(recoveryCodeRow.id)
      ]
    );

    await client.query('COMMIT');

    return res.status(200).json({
      success: true,
      pendingId,
      recoveryCodeId: recoveryCodeRow.id,
      options
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Recovery options error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to start account recovery. Please try again.'
    });
  } finally {
    client.release();
  }
});


/**
 * RECOVERY STEP 2: Verify new passkey and consume the recovery code.
 */
const recoveryVerifySchema = z.object({
  pendingId: z.string().uuid(),
  recoveryCodeId: z.string().uuid(),
  response: z.unknown()
});

router.post('/recover/verify', async (req, res) => {
  const parsed = recoveryVerifySchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: 'Invalid recovery verification request.'
    });
  }

  const { pendingId, recoveryCodeId, response } = parsed.data;

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Lock the pending registration using the recovery code id as device token.
    const pendingResult = await client.query(
      `SELECT *
       FROM public.pending_passkey_registrations
       WHERE id = $1
         AND device_token_hash = $2
         AND used_at IS NULL
         AND expires_at > NOW()`,
      [pendingId, hash(recoveryCodeId)]
    );

    if (!pendingResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: 'Recovery session expired or invalid. Start again.'
      });
    }

    const pending = pendingResult.rows[0];

    // Verify the new passkey.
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
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: 'Passkey verification failed.'
      });
    }

    if (!verification.verified || !verification.registrationInfo) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: 'Passkey could not be verified.'
      });
    }

    // Resolve the user from the stored user_handle (which is the user id).
    const userResult = await client.query(
      `SELECT id, username, display_name
       FROM public.users
       WHERE id = $1
         AND account_status = 'active'
       LIMIT 1`,
      [pending.user_handle]
    );

    if (!userResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: 'Account not found or inactive.'
      });
    }

    const user = userResult.rows[0];

    // Consume the recovery code atomically.
    const consumed = await client.query(
      `UPDATE public.account_recovery_codes
       SET used_at = NOW()
       WHERE id = $1
         AND user_id = $2
         AND used_at IS NULL
         AND revoked_at IS NULL
       RETURNING id`,
      [recoveryCodeId, user.id]
    );

    if (!consumed.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: 'Recovery code has already been used or is invalid.'
      });
    }

    // Consume the pending registration.
    await client.query(
      `UPDATE public.pending_passkey_registrations
       SET used_at = NOW()
       WHERE id = $1`,
      [pendingId]
    );

    const credential = verification.registrationInfo.credential;

    // Add the new passkey credential.
    await client.query(
      `INSERT INTO public.passkey_credentials (
         user_id, credential_id, public_key, counter,
         transports, device_type, backed_up
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (credential_id) DO NOTHING`,
      [
        user.id,
        credential.id,
        Buffer.from(credential.publicKey),
        credential.counter,
        credential.transports || [],
        verification.registrationInfo.credentialDeviceType,
        verification.registrationInfo.credentialBackedUp
      ]
    );

    const sessionToken = randomBytes(32).toString('hex');
    const sessionTokenHash = hash(sessionToken);
    const userAgent = req.get('user-agent')?.slice(0, 512) || null;
    const ipAddress = req.ip || null;

    await client.query(
      `INSERT INTO public.user_sessions (
         user_id, session_token_hash, expires_at, ip_address, user_agent
       )
       VALUES ($1, $2, NOW() + INTERVAL '${SESSION_DURATION_DAYS} days', $3, $4)`,
      [user.id, sessionTokenHash, ipAddress, userAgent]
    );

    await client.query(
      `INSERT INTO public.security_events (
         user_id, event_type, metadata, ip_address, user_agent
       )
       VALUES ($1, 'account_recovery_passkey_added', $2, $3, $4)`,
      [
        user.id,
        JSON.stringify({
          recoveryCodeId,
          deviceType: verification.registrationInfo.credentialDeviceType,
          backedUp: verification.registrationInfo.credentialBackedUp
        }),
        ipAddress,
        userAgent
      ]
    );

    await client.query('COMMIT');

    setSessionCookie(res, sessionToken);

    return res.status(200).json({
      success: true,
      message: 'New passkey added. You are now signed in.',
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name
      }
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Recovery verify error:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to complete account recovery. Please try again.'
    });
  } finally {
    client.release();
  }
});


/**
 * ADD PASSKEY: Register an additional passkey while already authenticated.
 * Used when a user logs in via recovery on a new device and wants to
 * permanently add that device's passkey to their account.
 */
router.post('/passkey/add', async (req, res) => {
  const sessionToken = req.cookies?.[SESSION_COOKIE];
  if (typeof sessionToken !== 'string' || !/^[a-f0-9]{64}$/.test(sessionToken)) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const sessionHash = hash(sessionToken);

  const client = await pool.connect();
  try {
    const sessionResult = await client.query(
      `SELECT user_id FROM public.user_sessions
       WHERE session_token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()
       LIMIT 1`,
      [sessionHash]
    );
    if (!sessionResult.rowCount) {
      return res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
    }
    const userId = sessionResult.rows[0].user_id;

    const userResult = await client.query(
      `SELECT id, username, display_name FROM public.users WHERE id = $1 AND account_status = 'active' LIMIT 1`,
      [userId]
    );
    if (!userResult.rowCount) {
      return res.status(401).json({ success: false, message: 'Account not found.' });
    }
    const user = userResult.rows[0];

    const userHandle = userId.replace(/-/g, '');
    const userID = Buffer.from(userHandle, 'hex');

    const existingCreds = await client.query(
      `SELECT credential_id, transports FROM public.passkey_credentials WHERE user_id = $1`,
      [userId]
    );

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: RP_ID,
      userID,
      userName: user.username,
      userDisplayName: user.display_name,
      attestationType: 'none',
      timeout: 60000,
      excludeCredentials: existingCreds.rows.map(c => ({
        id: c.credential_id,
        transports: c.transports
      })),
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required'
      }
    });

    const pendingId = randomUUID();
    await client.query(
      `INSERT INTO public.pending_passkey_registrations
         (id, username, display_name, user_handle, challenge, expires_at, device_token_hash)
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '10 minutes', $6)`,
      [pendingId, user.username, user.display_name, userId, options.challenge, hash(userId + sessionHash)]
    );

    return res.status(200).json({ success: true, pendingId, options });
  } catch (error) {
    console.error('Passkey add options error:', error);
    return res.status(500).json({ success: false, message: 'Unable to start passkey registration.' });
  } finally {
    client.release();
  }
});

router.post('/passkey/add/verify', async (req, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'Invalid request.' });
  }
  const { pendingId, response } = parsed.data;

  const sessionToken = req.cookies?.[SESSION_COOKIE];
  if (typeof sessionToken !== 'string' || !/^[a-f0-9]{64}$/.test(sessionToken)) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const sessionHash = hash(sessionToken);

  const client = await pool.connect();
  try {
    const sessionResult = await client.query(
      `SELECT user_id FROM public.user_sessions
       WHERE session_token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [sessionHash]
    );
    if (!sessionResult.rowCount) {
      return res.status(401).json({ success: false, message: 'Session expired.' });
    }
    const userId = sessionResult.rows[0].user_id;

    const pendingResult = await client.query(
      `SELECT * FROM public.pending_passkey_registrations
       WHERE id = $1 AND device_token_hash = $2 AND used_at IS NULL AND expires_at > NOW()`,
      [pendingId, hash(userId + sessionHash)]
    );
    if (!pendingResult.rowCount) {
      return res.status(400).json({ success: false, message: 'Registration session expired. Try again.' });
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
      return res.status(400).json({ success: false, message: 'Passkey verification failed.' });
    }

    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ success: false, message: 'Passkey could not be verified.' });
    }

    const credential = verification.registrationInfo.credential;
    const userAgent = req.get('user-agent')?.slice(0, 512) || null;
    const ipAddress = req.ip || null;

    await client.query('BEGIN');
    await client.query(
      `UPDATE public.pending_passkey_registrations SET used_at = NOW() WHERE id = $1`,
      [pendingId]
    );
    await client.query(
      `INSERT INTO public.passkey_credentials
         (user_id, credential_id, public_key, counter, transports, device_type, backed_up)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (credential_id) DO NOTHING`,
      [
        userId, credential.id, Buffer.from(credential.publicKey),
        credential.counter, credential.transports || [],
        verification.registrationInfo.credentialDeviceType,
        verification.registrationInfo.credentialBackedUp
      ]
    );
    await client.query(
      `INSERT INTO public.security_events (user_id, event_type, metadata, ip_address, user_agent)
       VALUES ($1, 'passkey_added', $2, $3, $4)`,
      [userId, JSON.stringify({ deviceType: verification.registrationInfo.credentialDeviceType }), ipAddress, userAgent]
    );
    await client.query('COMMIT');

    return res.status(200).json({ success: true, message: 'New passkey added to your account.' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Passkey add verify error:', error);
    return res.status(500).json({ success: false, message: 'Unable to add passkey.' });
  } finally {
    client.release();
  }
});


/**
 * LIST PASSKEYS: Returns all passkey credentials for the authenticated user.
 * Used by the profile page to show which devices are linked.
 */
router.get('/passkeys', async (req, res) => {
  const sessionToken = req.cookies?.[SESSION_COOKIE];
  if (typeof sessionToken !== 'string' || !/^[a-f0-9]{64}$/.test(sessionToken)) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const sessionHash = hash(sessionToken);
  try {
    const sessionResult = await pool.query(
      `SELECT user_id FROM public.user_sessions
       WHERE session_token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [sessionHash]
    );
    if (!sessionResult.rowCount) {
      return res.status(401).json({ success: false, message: 'Session expired.' });
    }
    const userId = sessionResult.rows[0].user_id;
    const result = await pool.query(
      `SELECT credential_id, device_type, backed_up, created_at, last_used_at, transports
       FROM public.passkey_credentials
       WHERE user_id = $1
       ORDER BY created_at ASC`,
      [userId]
    );
    return res.status(200).json({
      success: true,
      passkeys: result.rows.map((r, i) => ({
        id: r.credential_id,
        deviceType: r.device_type,
        backedUp: r.backed_up,
        transports: r.transports,
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at,
        label: i === 0 ? 'Primary device' : `Device ${i + 1}`
      }))
    });
  } catch (error) {
    console.error('List passkeys error:', error);
    return res.status(500).json({ success: false, message: 'Unable to list passkeys.' });
  }
});


/**
 * DEVICE LINK — STEP 1: Generate a 6-digit link code.
 *
 * Called from the already-authenticated device (the "approver").
 * Returns a short-lived 6-digit code the user types on the new device.
 * Code expires in 5 minutes. Only one active code per user at a time.
 */
const LINK_CODE_TTL_MINUTES = 5;

router.post('/device-link/generate', async (req, res) => {
  const sessionToken = req.cookies?.[SESSION_COOKIE];
  if (typeof sessionToken !== 'string' || !/^[a-f0-9]{64}$/.test(sessionToken)) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const sessionHash = hash(sessionToken);

  const client = await pool.connect();
  try {
    const sessionResult = await client.query(
      `SELECT user_id FROM public.user_sessions
       WHERE session_token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [sessionHash]
    );
    if (!sessionResult.rowCount) {
      return res.status(401).json({ success: false, message: 'Session expired.' });
    }
    const userId = sessionResult.rows[0].user_id;

    // Generate a 6-digit numeric code
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = hash(code);
    const linkId = randomUUID();

    // Revoke any existing unused link codes for this user
    await client.query(
      `UPDATE public.webauthn_challenges
       SET used_at = NOW()
       WHERE user_id = $1 AND purpose = 'device_link' AND used_at IS NULL`,
      [userId]
    );

    await client.query(
      `INSERT INTO public.webauthn_challenges (id, user_id, challenge, purpose, expires_at)
       VALUES ($1, $2, $3, 'device_link', NOW() + INTERVAL '${LINK_CODE_TTL_MINUTES} minutes')`,
      [linkId, userId, codeHash]
    );

    return res.status(200).json({
      success: true,
      linkId,
      code,
      expiresInSeconds: LINK_CODE_TTL_MINUTES * 60
    });
  } catch (error) {
    console.error('Device link generate error:', error);
    return res.status(500).json({ success: false, message: 'Unable to generate link code.' });
  } finally {
    client.release();
  }
});


/**
 * DEVICE LINK — STEP 2: New device enters the 6-digit code.
 *
 * Called from the NEW (unauthenticated) device.
 * Validates the code and returns WebAuthn registration options.
 * The new device then registers a passkey.
 */
const deviceLinkVerifySchema = z.object({
  code: z.string().regex(/^\d{6}$/)
});

router.post('/device-link/verify', async (req, res) => {
  const parsed = deviceLinkVerifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'Enter the 6-digit code shown on your other device.' });
  }

  const codeHash = hash(parsed.data.code);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const challengeResult = await client.query(
      `SELECT wc.id, wc.user_id, u.username, u.display_name
       FROM public.webauthn_challenges wc
       JOIN public.users u ON u.id = wc.user_id
       WHERE wc.challenge = $1
         AND wc.purpose = 'device_link'
         AND wc.used_at IS NULL
         AND wc.expires_at > NOW()
         AND u.account_status = 'active'
       FOR UPDATE OF wc
       LIMIT 1`,
      [codeHash]
    );

    if (!challengeResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Code is invalid or has expired. Ask your other device to generate a new one.' });
    }

    const { id: challengeRowId, user_id: userId, username, display_name: displayName } = challengeResult.rows[0];

    const existingCreds = await client.query(
      `SELECT credential_id, transports FROM public.passkey_credentials WHERE user_id = $1`,
      [userId]
    );

    const userHandle = userId.replace(/-/g, '');
    const userID = Buffer.from(userHandle, 'hex');

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: RP_ID,
      userID,
      userName: username,
      userDisplayName: displayName,
      attestationType: 'none',
      timeout: 120000,
      excludeCredentials: existingCreds.rows.map(c => ({
        id: c.credential_id,
        transports: c.transports
      })),
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required'
      }
    });

    const pendingId = randomUUID();
    // Use the challenge row id as the device token hash to tie this registration to the link code
    await client.query(
      `INSERT INTO public.pending_passkey_registrations
         (id, username, display_name, user_handle, challenge, expires_at, device_token_hash)
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '10 minutes', $6)`,
      [pendingId, username, displayName, userId, options.challenge, hash(challengeRowId)]
    );

    // Mark the link code as used so it can't be replayed
    await client.query(
      `UPDATE public.webauthn_challenges SET used_at = NOW() WHERE id = $1`,
      [challengeRowId]
    );

    await client.query('COMMIT');

    return res.status(200).json({
      success: true,
      pendingId,
      challengeRowId,
      displayName,
      username,
      options
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Device link verify error:', error);
    return res.status(500).json({ success: false, message: 'Unable to verify link code.' });
  } finally {
    client.release();
  }
});


/**
 * DEVICE LINK — STEP 3: New device completes passkey registration.
 *
 * Called from the new device after the WebAuthn ceremony.
 * Creates the passkey credential and a new session for the new device.
 */
const deviceLinkCompleteSchema = z.object({
  pendingId: z.string().uuid(),
  challengeRowId: z.string().uuid(),
  response: z.unknown()
});

router.post('/device-link/complete', async (req, res) => {
  const parsed = deviceLinkCompleteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'Invalid request.' });
  }
  const { pendingId, challengeRowId, response } = parsed.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const pendingResult = await client.query(
      `SELECT * FROM public.pending_passkey_registrations
       WHERE id = $1 AND device_token_hash = $2 AND used_at IS NULL AND expires_at > NOW()`,
      [pendingId, hash(challengeRowId)]
    );
    if (!pendingResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Link session expired. Start again.' });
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
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Passkey verification failed.' });
    }

    if (!verification.verified || !verification.registrationInfo) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Passkey could not be verified.' });
    }

    const userResult = await client.query(
      `SELECT id, username, display_name FROM public.users WHERE id = $1 AND account_status = 'active' LIMIT 1`,
      [pending.user_handle]
    );
    if (!userResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Account not found.' });
    }
    const user = userResult.rows[0];

    await client.query(
      `UPDATE public.pending_passkey_registrations SET used_at = NOW() WHERE id = $1`,
      [pendingId]
    );

    const credential = verification.registrationInfo.credential;
    const userAgent = req.get('user-agent')?.slice(0, 512) || null;
    const ipAddress = req.ip || null;

    await client.query(
      `INSERT INTO public.passkey_credentials
         (user_id, credential_id, public_key, counter, transports, device_type, backed_up)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (credential_id) DO NOTHING`,
      [
        user.id, credential.id, Buffer.from(credential.publicKey),
        credential.counter, credential.transports || [],
        verification.registrationInfo.credentialDeviceType,
        verification.registrationInfo.credentialBackedUp
      ]
    );

    const sessionToken = randomBytes(32).toString('hex');
    const sessionTokenHash = hash(sessionToken);

    await client.query(
      `INSERT INTO public.user_sessions (user_id, session_token_hash, expires_at, ip_address, user_agent)
       VALUES ($1, $2, NOW() + INTERVAL '${SESSION_DURATION_DAYS} days', $3, $4)`,
      [user.id, sessionTokenHash, ipAddress, userAgent]
    );

    await client.query(
      `INSERT INTO public.security_events (user_id, event_type, metadata, ip_address, user_agent)
       VALUES ($1, 'device_linked', $2, $3, $4)`,
      [
        user.id,
        JSON.stringify({ deviceType: verification.registrationInfo.credentialDeviceType, method: 'link_code' }),
        ipAddress, userAgent
      ]
    );

    await client.query('COMMIT');

    // Set session cookie on the new device
    setSessionCookie(res, sessionToken);

    const profileCheck = await pool.query(
      `SELECT 1 FROM public.user_survey_profiles WHERE user_id = $1 AND consented_at IS NOT NULL LIMIT 1`,
      [user.id]
    );

    return res.status(200).json({
      success: true,
      message: 'Device linked. You are now signed in.',
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        hasSurveyProfile: (profileCheck.rowCount ?? 0) > 0
      }
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Device link complete error:', error);
    return res.status(500).json({ success: false, message: 'Unable to complete device linking.' });
  } finally {
    client.release();
  }
});



router.post('/recovery-codes/generate', async (req, res) => {
  const sessionToken = req.cookies?.[SESSION_COOKIE];
  if (typeof sessionToken !== 'string' || !/^[a-f0-9]{64}$/.test(sessionToken)) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const sessionHash = hash(sessionToken);

  const client = await pool.connect();
  try {
    const sessionResult = await client.query(
      `SELECT user_id FROM public.user_sessions
       WHERE session_token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [sessionHash]
    );
    if (!sessionResult.rowCount) {
      return res.status(401).json({ success: false, message: 'Session expired.' });
    }
    const userId = sessionResult.rows[0].user_id;

    await client.query('BEGIN');
    // Revoke all existing unused codes.
    await client.query(
      `UPDATE public.account_recovery_codes SET revoked_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
      [userId]
    );

    const batchId = randomUUID();
    const plainCodes: string[] = [];
    for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
      const code = generateRecoveryCode();
      plainCodes.push(code);
      await client.query(
        `INSERT INTO public.account_recovery_codes (user_id, batch_id, code_hash) VALUES ($1, $2, $3)`,
        [userId, batchId, hash(normalizeRecoveryCode(code))]
      );
    }

    await client.query(
      `INSERT INTO public.security_events (user_id, event_type, metadata, ip_address, user_agent)
       VALUES ($1, 'recovery_codes_regenerated', $2, $3, $4)`,
      [userId, JSON.stringify({ count: RECOVERY_CODE_COUNT }), req.ip || null, req.get('user-agent')?.slice(0, 512) || null]
    );
    await client.query('COMMIT');

    return res.status(200).json({ success: true, recoveryCodes: plainCodes });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Recovery codes generate error:', error);
    return res.status(500).json({ success: false, message: 'Unable to generate recovery codes.' });
  } finally {
    client.release();
  }
});

/**
 * RECOVERY CODES STATUS: Check how many unused codes remain.
 */
router.get('/recovery-codes/status', async (req, res) => {
  const sessionToken = req.cookies?.[SESSION_COOKIE];
  if (typeof sessionToken !== 'string' || !/^[a-f0-9]{64}$/.test(sessionToken)) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  const sessionHash = hash(sessionToken);
  try {
    const sessionResult = await pool.query(
      `SELECT user_id FROM public.user_sessions
       WHERE session_token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [sessionHash]
    );
    if (!sessionResult.rowCount) {
      return res.status(401).json({ success: false, message: 'Session expired.' });
    }
    const userId = sessionResult.rows[0].user_id;
    const result = await pool.query(
      `SELECT COUNT(*)::int AS remaining FROM public.account_recovery_codes
       WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
      [userId]
    );
    return res.status(200).json({ success: true, remaining: result.rows[0].remaining });
  } catch (error) {
    console.error('Recovery codes status error:', error);
    return res.status(500).json({ success: false, message: 'Unable to check recovery codes.' });
  }
});


/**
 * LOGOUT: Revoke the current session.
 */
router.post('/logout', async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];

  if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) {
    const tokenHash = hash(token);
    try {
      await pool.query(
        `UPDATE public.user_sessions
         SET revoked_at = NOW()
         WHERE session_token_hash = $1
           AND revoked_at IS NULL`,
        [tokenHash]
      );
    } catch {
      // Best-effort — clear the cookie regardless.
    }
  }

  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: 'lax',
    path: '/'
  });

  return res.status(200).json({ success: true, message: 'Signed out.' });
});


export default router;