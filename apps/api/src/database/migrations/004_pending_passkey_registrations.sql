-- Avenza temporary passkey registration workflow.
-- User accounts are created only after successful WebAuthn verification.

CREATE TABLE public.pending_passkey_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    username VARCHAR(24) NOT NULL
        CHECK (username ~ '^[a-z0-9_]{3,24}$'),

    display_name VARCHAR(60) NOT NULL
        CHECK (LENGTH(BTRIM(display_name)) BETWEEN 1 AND 60),

    user_handle UUID NOT NULL UNIQUE,

    challenge TEXT NOT NULL UNIQUE,

    expires_at TIMESTAMPTZ NOT NULL,

    used_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent concurrent active registrations from reserving the same username.
CREATE UNIQUE INDEX pending_registrations_username_unique
    ON public.pending_passkey_registrations (LOWER(username))
    WHERE used_at IS NULL;

CREATE INDEX pending_registrations_expiry_idx
    ON public.pending_passkey_registrations (expires_at);

-- Reserve administrative and system usernames.
CREATE TABLE public.reserved_usernames (
    username VARCHAR(24) PRIMARY KEY
        CHECK (username ~ '^[a-z0-9_]{3,24}$'),

    reason VARCHAR(100) NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.reserved_usernames (username, reason)
VALUES
    ('admin', 'Administrative account'),
    ('administrator', 'Administrative account'),
    ('avenza', 'Platform identity'),
    ('support', 'Customer support'),
    ('security', 'Security identity'),
    ('system', 'System identity'),
    ('moderator', 'Moderation identity'),
    ('api', 'Technical endpoint identity'),
    ('help', 'Help centre identity'),
    ('official', 'Platform identity');
