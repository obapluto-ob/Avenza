-- Avenza survey eligibility profile.
-- These details are separate from passkey authentication.

CREATE TABLE public.user_survey_profiles (
    user_id UUID PRIMARY KEY
        REFERENCES public.users(id) ON DELETE CASCADE,

    age INTEGER NOT NULL
        CHECK (age BETWEEN 0 AND 130),

    gender VARCHAR(10) NOT NULL
        CHECK (gender IN ('male', 'female')),

    consented_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
