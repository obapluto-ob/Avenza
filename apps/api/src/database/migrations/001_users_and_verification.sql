CREATE TABLE public.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    phone_number VARCHAR(20) NOT NULL UNIQUE,
    email VARCHAR(255),
    password_hash TEXT,

    phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,

    account_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (
            account_status IN (
                'pending',
                'active',
                'restricted',
                'suspended',
                'closed'
            )
        ),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT users_phone_format
        CHECK (phone_number ~ '^\+254[17][0-9]{8}$')
);

CREATE UNIQUE INDEX users_email_unique_lower
ON public.users (LOWER(email))
WHERE email IS NOT NULL;

CREATE TABLE public.user_verification_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL REFERENCES public.users(id)
        ON DELETE CASCADE,

    verification_type VARCHAR(10) NOT NULL
        CHECK (verification_type IN ('phone', 'email')),

    code_hash TEXT NOT NULL,

    expires_at TIMESTAMPTZ NOT NULL,
    verified_at TIMESTAMPTZ,

    attempts INTEGER NOT NULL DEFAULT 0
        CHECK (attempts >= 0),

    max_attempts INTEGER NOT NULL DEFAULT 5
        CHECK (max_attempts BETWEEN 1 AND 10),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX verification_challenges_user_idx
ON public.user_verification_challenges (user_id);

CREATE INDEX verification_challenges_expiry_idx
ON public.user_verification_challenges (expires_at);
