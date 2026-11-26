-- Avenza survey and wallet foundation.

CREATE TABLE public.survey_offer_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    provider VARCHAR(30) NOT NULL DEFAULT 'mypinio',

    app_id VARCHAR(100) NOT NULL,

    country CHAR(2) NOT NULL DEFAULT 'KE',

    locale VARCHAR(10) NOT NULL DEFAULT 'en-KE',

    reward_unit_name VARCHAR(30),

    has_surveys BOOLEAN NOT NULL DEFAULT FALSE,

    survey_count INTEGER NOT NULL DEFAULT 0
        CHECK (survey_count >= 0),

    response_metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX survey_offer_requests_user_idx
ON public.survey_offer_requests(user_id, requested_at DESC);


CREATE TABLE public.survey_offers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    request_id UUID NOT NULL
        REFERENCES public.survey_offer_requests(id) ON DELETE RESTRICT,

    user_id UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    provider_survey_id VARCHAR(150) NOT NULL,

    entry_link TEXT NOT NULL,

    publisher_cpi_usd NUMERIC(12, 6) NOT NULL
        CHECK (publisher_cpi_usd >= 0),

    user_reward_amount NUMERIC(18, 6) NOT NULL
        CHECK (user_reward_amount >= 0),

    reward_unit_name VARCHAR(30) NOT NULL,

    length_minutes INTEGER,

    incidence_rate NUMERIC(6, 2),

    category VARCHAR(100),

    offer_metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX survey_offers_user_idx
ON public.survey_offers(user_id, fetched_at DESC);

CREATE INDEX survey_offers_request_idx
ON public.survey_offers(request_id);


CREATE TABLE public.survey_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    offer_id UUID
        REFERENCES public.survey_offers(id) ON DELETE RESTRICT,

    provider VARCHAR(30) NOT NULL DEFAULT 'mypinio',

    provider_survey_id VARCHAR(150),

    sub_id_1 VARCHAR(150),

    entry_link_code VARCHAR(100),

    status VARCHAR(20) NOT NULL DEFAULT 'started'
        CHECK (
            status IN (
                'started',
                'completed',
                'screened_out',
                'cancelled'
            )
        ),

    screenout_reason VARCHAR(64),

    publisher_cpi_usd NUMERIC(12, 6)
        CHECK (
            publisher_cpi_usd IS NULL
            OR publisher_cpi_usd >= 0
        ),

    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    completed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX survey_sessions_entry_code_unique
ON public.survey_sessions(provider, entry_link_code)
WHERE entry_link_code IS NOT NULL;

CREATE UNIQUE INDEX survey_sessions_sub_id_unique
ON public.survey_sessions(sub_id_1)
WHERE sub_id_1 IS NOT NULL;

CREATE INDEX survey_sessions_user_idx
ON public.survey_sessions(user_id, created_at DESC);

CREATE INDEX survey_sessions_status_idx
ON public.survey_sessions(status, created_at DESC);


CREATE TABLE public.wallet_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    survey_session_id UUID
        REFERENCES public.survey_sessions(id) ON DELETE RESTRICT,

    transaction_type VARCHAR(30) NOT NULL
        CHECK (
            transaction_type IN (
                'survey_credit',
                'withdrawal_debit',
                'reversal',
                'adjustment_credit',
                'adjustment_debit'
            )
        ),

    amount NUMERIC(18, 6) NOT NULL
        CHECK (amount > 0),

    unit VARCHAR(30) NOT NULL,

    idempotency_key VARCHAR(150) NOT NULL UNIQUE,

    description TEXT,

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX wallet_one_survey_credit
ON public.wallet_transactions(survey_session_id)
WHERE transaction_type = 'survey_credit';

CREATE INDEX wallet_transactions_user_idx
ON public.wallet_transactions(user_id, created_at DESC);

CREATE INDEX wallet_transactions_session_idx
ON public.wallet_transactions(survey_session_id);

-- Preserve the exact reward offered when a survey is started.

ALTER TABLE public.survey_sessions
ADD COLUMN user_reward_amount NUMERIC(18, 6)
CHECK (
    user_reward_amount IS NULL
    OR user_reward_amount >= 0
);

ALTER TABLE public.survey_sessions
ADD COLUMN reward_unit_name VARCHAR(30);
