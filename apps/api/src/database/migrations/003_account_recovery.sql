-- Avenza account recovery and security audit foundation.
-- Previous migrations remain unchanged.

-- 1. Allow WebAuthn challenges for account recovery.
ALTER TABLE public.webauthn_challenges
    DROP CONSTRAINT webauthn_challenges_purpose_check;

ALTER TABLE public.webauthn_challenges
    ADD CONSTRAINT webauthn_challenges_purpose_check
    CHECK (
        purpose IN (
            'registration',
            'authentication',
            'recovery'
        )
    );

-- 2. Store hashed, single-use recovery codes.
CREATE TABLE public.account_recovery_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    batch_id UUID NOT NULL,

    code_hash CHAR(64) NOT NULL UNIQUE
        CHECK (code_hash ~ '^[a-f0-9]{64}$'),

    used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX recovery_codes_user_idx
    ON public.account_recovery_codes(user_id);

CREATE INDEX recovery_codes_active_idx
    ON public.account_recovery_codes(user_id, batch_id)
    WHERE used_at IS NULL
      AND revoked_at IS NULL;

-- 3. Track manual account recovery requests.
CREATE TABLE public.account_recovery_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID
        REFERENCES public.users(id)
        ON DELETE SET NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'under_review',
                'approved',
                'rejected',
                'cancelled',
                'expired'
            )
        ),

    request_reason TEXT,

    reviewer_notes TEXT,
    reviewed_at TIMESTAMPTZ,

    expires_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW() + INTERVAL '7 days',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX recovery_requests_user_idx
    ON public.account_recovery_requests(user_id);

CREATE INDEX recovery_requests_status_idx
    ON public.account_recovery_requests(status, created_at);

CREATE UNIQUE INDEX recovery_requests_one_pending_user
    ON public.account_recovery_requests(user_id)
    WHERE status IN ('pending', 'under_review')
      AND user_id IS NOT NULL;

-- 4. Record important account security events.
CREATE TABLE public.security_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID
        REFERENCES public.users(id)
        ON DELETE SET NULL,

    event_type VARCHAR(64) NOT NULL
        CHECK (event_type ~ '^[a-z_]{3,64}$'),

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB
        CHECK (jsonb_typeof(metadata) = 'object'),

    ip_address INET,
    user_agent VARCHAR(512),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX security_events_user_idx
    ON public.security_events(user_id, created_at DESC);

CREATE INDEX security_events_type_idx
    ON public.security_events(event_type, created_at DESC);
