-- =========================================================
-- AVENZA MIGRATION 010
-- MyPinio postback and wallet safety
-- =========================================================



-- =========================================================
-- 1. SUPPORT SAFE MYPI NIO TEST EVENTS
-- =========================================================

ALTER TABLE public.mypinio_postback_events
DROP CONSTRAINT mypinio_postback_events_event_type_check;

ALTER TABLE public.mypinio_postback_events
ADD CONSTRAINT mypinio_postback_events_event_type_check
CHECK (
    event_type IN (
        'complete',
        'screenout',
        'reversal',
        'reinstatement',
        'test'
    )
);

ALTER TABLE public.mypinio_postback_events
DROP CONSTRAINT mypinio_event_amount_validation;

ALTER TABLE public.mypinio_postback_events
ADD CONSTRAINT mypinio_event_amount_validation
CHECK (
    (
        event_type = 'complete'
        AND amount_usd > 0
    )
    OR (
        event_type = 'screenout'
        AND amount_usd = 0
    )
    OR (
        event_type = 'reversal'
        AND amount_usd < 0
    )
    OR (
        event_type = 'reinstatement'
        AND amount_usd > 0
    )
    OR (
        event_type = 'test'
        AND amount_usd = 0
    )
);

-- =========================================================
-- 2. SUPPORT SURVEY REINSTATEMENT CREDITS
-- =========================================================

ALTER TABLE public.wallet_transactions
DROP CONSTRAINT wallet_transactions_transaction_type_check;

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_transactions_transaction_type_check
CHECK (
    transaction_type IN (
        'survey_credit',
        'withdrawal_debit',
        'reversal',
        'adjustment_credit',
        'adjustment_debit',
        'survey_reinstatement_credit'
    )
);

-- Every reinstatement credit must reference its original
-- reward claim and survey session.

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_survey_reinstatement_requires_claim
CHECK (
    transaction_type <> 'survey_reinstatement_credit'
    OR (
        reward_claim_id IS NOT NULL
        AND survey_session_id IS NOT NULL
    )
);

-- =========================================================
-- 3. VALIDATE SURVEY REINSTATEMENT CREDITS
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_survey_wallet_credit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    claim_user_id UUID;
    claim_session_id UUID;
    claim_reward NUMERIC(18, 6);
    claim_unit VARCHAR(30);
    claim_provider_status VARCHAR(20);
    claim_funding_status VARCHAR(20);
BEGIN

    IF NEW.transaction_type IN (
        'survey_credit',
        'survey_reinstatement_credit'
    ) THEN

        IF NEW.reward_claim_id IS NULL
           OR NEW.survey_session_id IS NULL THEN
            RAISE EXCEPTION
                'Survey reward credits require a claim and session.';
        END IF;

        SELECT
            user_id,
            survey_session_id,
            user_reward_amount,
            reward_unit_name,
            provider_status,
            funding_status
        INTO
            claim_user_id,
            claim_session_id,
            claim_reward,
            claim_unit,
            claim_provider_status,
            claim_funding_status
        FROM public.survey_reward_claims
        WHERE id = NEW.reward_claim_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Reward claim does not exist.';
        END IF;

        IF NEW.user_id <> claim_user_id
           OR NEW.survey_session_id <> claim_session_id THEN
            RAISE EXCEPTION
                'Wallet transaction owner or session does not match the reward claim.';
        END IF;

        IF NEW.amount <> claim_reward
           OR NEW.unit <> claim_unit THEN
            RAISE EXCEPTION
                'Wallet amount or unit does not match the approved reward.';
        END IF;

        IF claim_provider_status <> 'approved'
           OR claim_funding_status <> 'confirmed' THEN
            RAISE EXCEPTION
                'Reward is not approved and fully funded.';
        END IF;

    END IF;

    RETURN NEW;
END;
$$;

-- =========================================================
-- 4. VALIDATE SURVEY REVERSAL DEBITS
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_survey_wallet_reversal()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    claim_user_id UUID;
    claim_session_id UUID;
    claim_reward NUMERIC(18, 6);
    claim_unit VARCHAR(30);
    claim_provider_status VARCHAR(20);
    claim_wallet_status VARCHAR(20);

    total_credits INTEGER;
    total_reversals INTEGER;
BEGIN

    IF NEW.transaction_type <> 'reversal' THEN
        RETURN NEW;
    END IF;

    IF NEW.reward_claim_id IS NULL
       OR NEW.survey_session_id IS NULL THEN
        RAISE EXCEPTION
            'Survey reversals require a reward claim and survey session.';
    END IF;

    SELECT
        user_id,
        survey_session_id,
        user_reward_amount,
        reward_unit_name,
        provider_status,
        wallet_status
    INTO
        claim_user_id,
        claim_session_id,
        claim_reward,
        claim_unit,
        claim_provider_status,
        claim_wallet_status
    FROM public.survey_reward_claims
    WHERE id = NEW.reward_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reward claim does not exist.';
    END IF;

    IF NEW.user_id <> claim_user_id
       OR NEW.survey_session_id <> claim_session_id THEN
        RAISE EXCEPTION
            'Reversal owner or session does not match the reward claim.';
    END IF;

    IF NEW.amount <> claim_reward
       OR NEW.unit <> claim_unit THEN
        RAISE EXCEPTION
            'Reversal amount or unit does not match the original reward.';
    END IF;

    IF claim_provider_status <> 'reversed'
       OR claim_wallet_status <> 'credited' THEN
        RAISE EXCEPTION
            'Only a credited reward with a confirmed provider reversal can be debited.';
    END IF;

    -- Count all original and reinstatement credits,
    -- then compare them with previously recorded reversals.
    SELECT
        COUNT(*) FILTER (
            WHERE transaction_type IN (
                'survey_credit',
                'survey_reinstatement_credit'
            )
        )::INTEGER,

        COUNT(*) FILTER (
            WHERE transaction_type = 'reversal'
        )::INTEGER

    INTO
        total_credits,
        total_reversals

    FROM public.wallet_transactions
    WHERE reward_claim_id = NEW.reward_claim_id;

    -- A reversal is permitted only when an outstanding
    -- wallet credit exists for this reward claim.
    IF total_credits <= total_reversals THEN
        RAISE EXCEPTION
            'Cannot reverse a reward without an outstanding wallet credit.';
    END IF;

    RETURN NEW;
END;
$$;

-- =========================================================
-- 5. VALIDATE SURVEY REINSTATEMENT CREDITS
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_survey_reinstatement()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    claim_provider_status VARCHAR(20);
    claim_wallet_status VARCHAR(20);
    claim_funding_status VARCHAR(20);
BEGIN

    IF NEW.transaction_type <> 'survey_reinstatement_credit' THEN
        RETURN NEW;
    END IF;

    SELECT
        provider_status,
        wallet_status,
        funding_status
    INTO
        claim_provider_status,
        claim_wallet_status,
        claim_funding_status
    FROM public.survey_reward_claims
    WHERE id = NEW.reward_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reward claim does not exist.';
    END IF;

    IF claim_provider_status <> 'approved'
       OR claim_wallet_status <> 'reversed'
       OR claim_funding_status <> 'confirmed' THEN
        RAISE EXCEPTION
            'A reinstatement requires a previously reversed, approved and fully funded reward.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER survey_wallet_reinstatement_validation
BEFORE INSERT
ON public.wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_survey_reinstatement();

-- =========================================================
-- 7. ALLOW ATOMIC PROVIDER REVERSAL TRANSITIONS
-- =========================================================

ALTER TABLE public.survey_reward_claims
DROP CONSTRAINT survey_reward_claims_credit_timestamp;

ALTER TABLE public.survey_reward_claims
ADD CONSTRAINT survey_reward_claims_credit_timestamp
CHECK (
    wallet_status <> 'credited'
    OR (
        credited_at IS NOT NULL
        AND provider_status IN ('approved', 'reversed')
        AND funding_status = 'confirmed'
    )
);

