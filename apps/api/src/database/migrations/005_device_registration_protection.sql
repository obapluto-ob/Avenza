-- Avenza device registration protection.
-- A browser installation should not register multiple accounts.

-- 1. Store a hash of the browser's random device token
-- alongside pending registrations.

ALTER TABLE public.pending_passkey_registrations
ADD COLUMN device_token_hash CHAR(64)
CHECK (
    device_token_hash IS NULL
    OR device_token_hash ~ '^[a-f0-9]{64}$'
);

-- Prevent simultaneous pending registrations from the same device.

CREATE UNIQUE INDEX pending_registration_device_unique
ON public.pending_passkey_registrations (device_token_hash)
WHERE used_at IS NULL
AND device_token_hash IS NOT NULL;


-- 2. Register browser installations against permanent accounts.

CREATE TABLE public.user_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    device_token_hash CHAR(64) NOT NULL UNIQUE
        CHECK (device_token_hash ~ '^[a-f0-9]{64}$'),

    ip_address INET,

    user_agent VARCHAR(512),

    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    revoked_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only one active account association per browser installation.

CREATE UNIQUE INDEX user_devices_active_token_unique
ON public.user_devices (device_token_hash)
WHERE revoked_at IS NULL;

CREATE INDEX user_devices_user_idx
ON public.user_devices (user_id);

CREATE INDEX user_devices_last_seen_idx
ON public.user_devices (last_seen_at DESC);
