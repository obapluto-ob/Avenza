-- Avenza passkey-only authentication.
-- Migration 001 remains unchanged.

-- 1. Make phone numbers optional during account creation.
-- Keep the existing Kenyan phone format constraint for numbers
-- that may be collected later for M-Pesa payouts.
ALTER TABLE public.users
    ALTER COLUMN phone_number DROP NOT NULL;

-- 2. Add account identity fields.
ALTER TABLE public.users
    ADD COLUMN username VARCHAR(24),
    ADD COLUMN display_name VARCHAR(60);

ALTER TABLE public.users
    ADD CONSTRAINT users_username_format
    CHECK (
        username IS NULL
        OR username ~ '^[a-z0-9_]{3,24}$'
    );

ALTER TABLE public.users
    ADD CONSTRAINT users_display_name_format
    CHECK (
        display_name IS NULL
        OR (
            LENGTH(BTRIM(display_name)) BETWEEN 1 AND 60
        )
    );

CREATE UNIQUE INDEX users_username_unique_lower
    ON public.users (LOWER(username))
    WHERE username IS NOT NULL;

-- 3. Store multiple passkeys per user.
CREATE TABLE public.passkey_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    credential_id TEXT NOT NULL UNIQUE,
    public_key BYTEA NOT NULL,

    counter BIGINT NOT NULL DEFAULT 0
        CHECK (counter >= 0),

    transports TEXT[] NOT NULL DEFAULT '{}',

    device_type VARCHAR(20) NOT NULL
        CHECK (device_type IN ('singleDevice', 'multiDevice')),

    backed_up BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ
);

CREATE INDEX passkey_credentials_user_idx
    ON public.passkey_credentials(user_id);

-- 4. Store short-lived, one-time WebAuthn challenges.
CREATE TABLE public.webauthn_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    challenge TEXT NOT NULL UNIQUE,

    purpose VARCHAR(20) NOT NULL
        CHECK (purpose IN ('registration', 'authentication')),

    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX webauthn_challenges_user_idx
    ON public.webauthn_challenges(user_id);

CREATE INDEX webauthn_challenges_expiry_idx
    ON public.webauthn_challenges(expires_at);

-- 5. Store hashed session tokens, never raw session tokens.
CREATE TABLE public.user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    session_token_hash CHAR(64) NOT NULL UNIQUE
        CHECK (session_token_hash ~ '^[a-f0-9]{64}$'),

    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,

    ip_address INET,
    user_agent VARCHAR(512),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ
);

CREATE INDEX user_sessions_user_idx
    ON public.user_sessions(user_id);

CREATE INDEX user_sessions_active_idx
    ON public.user_sessions(user_id, expires_at)
    WHERE revoked_at IS NULL;
