-- =========================================================
-- AVENZA: SURVEY REWARD AND FUNDING RECONCILIATION
-- Migration 008
--
-- Migrations 001-007 remain unchanged.
--
-- IMPORTANT FINANCIAL RULE:
-- Provider completion does not equal provider payment.
-- Wallet credits are released only after:
--   1. Provider approval.
--   2. Actual provider funds received.
--   3. Funding reconciliation confirmed.
--
-- Avenza's 70% user reward share is already calculated
-- from the provider's configured reward amount.
-- Do not deduct another 30% from that amount.
-- =========================================================


-- =========================================================
-- 1. REWARD CLAIMS
-- =========================================================

CREATE TABLE public.survey_reward_claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    survey_session_id UUID NOT NULL
        REFERENCES public.survey_sessions(id)
        ON DELETE RESTRICT,

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    provider VARCHAR(30) NOT NULL DEFAULT 'mypinio',

    publisher_cpi_usd NUMERIC(12, 6) NOT NULL
        CHECK (publisher_cpi_usd > 0),

    user_reward_amount NUMERIC(18, 6) NOT NULL
        CHECK (user_reward_amount > 0),

    reward_unit_name VARCHAR(30) NOT NULL
        CHECK (LENGTH(TRIM(reward_unit_name)) > 0),

    provider_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (
            provider_status IN (
                'pending',
                'approved',
                'reversed'
            )
        ),

    funding_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (
            funding_status IN (
                'pending',
                'confirmed',
                'voided'
            )
        ),

    wallet_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (
            wallet_status IN (
                'pending',
                'credited',
                'reversed'
            )
        ),

    provider_completed_at TIMESTAMPTZ,

    funds_received_at TIMESTAMPTZ,

    credited_at TIMESTAMPTZ,

    reversed_at TIMESTAMPTZ,

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT survey_reward_claims_one_per_session
        UNIQUE (survey_session_id),

    CONSTRAINT survey_reward_claims_funding_timestamp
        CHECK (
            funding_status <> 'confirmed'
            OR funds_received_at IS NOT NULL
        ),

    CONSTRAINT survey_reward_claims_credit_timestamp
        CHECK (
            wallet_status <> 'credited'
            OR (
                credited_at IS NOT NULL
                AND provider_status = 'approved'
                AND funding_status = 'confirmed'
            )
        ),

    CONSTRAINT survey_reward_claims_reversal_timestamp
        CHECK (
            wallet_status <> 'reversed'
            OR reversed_at IS NOT NULL
        )
);


-- A session must be referenced together with its owner.
-- This enables composite foreign keys below.

ALTER TABLE public.survey_sessions
ADD CONSTRAINT survey_sessions_id_user_unique
UNIQUE (id, user_id);


-- A reward claim must belong to the owner of its session.

ALTER TABLE public.survey_reward_claims
ADD CONSTRAINT reward_claim_session_owner_fk
FOREIGN KEY (survey_session_id, user_id)
REFERENCES public.survey_sessions(id, user_id)
ON DELETE RESTRICT;


-- Provides the exact composite identity required by
-- wallet_transactions.

ALTER TABLE public.survey_reward_claims
ADD CONSTRAINT reward_claim_identity_owner_session_unique
UNIQUE (id, user_id, survey_session_id);


CREATE INDEX survey_reward_claims_user_idx
ON public.survey_reward_claims(user_id, created_at DESC);

CREATE INDEX survey_reward_claims_provider_status_idx
ON public.survey_reward_claims(provider_status, created_at DESC);

CREATE INDEX survey_reward_claims_funding_status_idx
ON public.survey_reward_claims(funding_status, created_at DESC);

CREATE INDEX survey_reward_claims_wallet_status_idx
ON public.survey_reward_claims(wallet_status, created_at DESC);


-- =========================================================
-- 2. MY PINIO SERVER-TO-SERVER EVENT LEDGER
-- =========================================================

CREATE TABLE public.mypinio_postback_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    reward_claim_id UUID
        REFERENCES public.survey_reward_claims(id)
        ON DELETE RESTRICT,

    provider_event_id VARCHAR(150) NOT NULL UNIQUE,

    event_type VARCHAR(30) NOT NULL
        CHECK (
            event_type IN (
                'complete',
                'screenout',
                'reversal',
                'reinstatement'
            )
        ),

    app_id VARCHAR(100) NOT NULL,

    panelist_id VARCHAR(150) NOT NULL,

    entry_link_code VARCHAR(100),

    survey_id VARCHAR(150),

    sub_id_1 VARCHAR(150),

    sub_id_2 VARCHAR(150),

    sub_id_3 VARCHAR(150),

    amount_usd NUMERIC(12, 6) NOT NULL,

    currency CHAR(3) NOT NULL DEFAULT 'USD'
        CHECK (currency = 'USD'),

    occurred_at TIMESTAMPTZ,

    sent_at TIMESTAMPTZ,

    signature_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    processing_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (
            processing_status IN (
                'pending',
                'processed',
                'ignored',
                'failed'
            )
        ),

    processing_error TEXT,

    raw_body TEXT NOT NULL,

    payload JSONB NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT mypinio_event_amount_validation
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
        )
);


CREATE INDEX mypinio_events_entry_code_idx
ON public.mypinio_postback_events(entry_link_code);

CREATE INDEX mypinio_events_claim_idx
ON public.mypinio_postback_events(reward_claim_id);

CREATE INDEX mypinio_events_processing_idx
ON public.mypinio_postback_events(processing_status, created_at);


-- =========================================================
-- 3. PROVIDER FUNDING RECONCILIATION
-- =========================================================

CREATE TABLE public.provider_funding_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    provider VARCHAR(30) NOT NULL DEFAULT 'mypinio',

    external_reference VARCHAR(150) NOT NULL,

    currency CHAR(3) NOT NULL DEFAULT 'USD'
        CHECK (currency = 'USD'),

    total_amount NUMERIC(18, 6) NOT NULL
        CHECK (total_amount > 0),

    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (
            status IN (
                'draft',
                'confirmed',
                'voided'
            )
        ),

    received_at TIMESTAMPTZ,

    confirmed_at TIMESTAMPTZ,

    confirmed_by UUID
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    notes TEXT,

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT provider_funding_reference_unique
        UNIQUE (provider, external_reference),

    CONSTRAINT provider_funding_confirmation_fields
        CHECK (
            status <> 'confirmed'
            OR (
                received_at IS NOT NULL
                AND confirmed_at IS NOT NULL
                AND confirmed_by IS NOT NULL
            )
        )
);


CREATE INDEX provider_funding_status_idx
ON public.provider_funding_reconciliations(status, created_at DESC);


-- =========================================================
-- 4. FUNDING ALLOCATIONS
-- =========================================================

CREATE TABLE public.provider_funding_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    reconciliation_id UUID NOT NULL
        REFERENCES public.provider_funding_reconciliations(id)
        ON DELETE RESTRICT,

    reward_claim_id UUID NOT NULL
        REFERENCES public.survey_reward_claims(id)
        ON DELETE RESTRICT,

    allocated_amount_usd NUMERIC(18, 6) NOT NULL
        CHECK (allocated_amount_usd > 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT funding_allocation_unique
        UNIQUE (reconciliation_id, reward_claim_id)
);


CREATE INDEX provider_funding_allocations_claim_idx
ON public.provider_funding_allocations(reward_claim_id);


-- =========================================================
-- 5. LINK WALLET CREDITS TO REWARD CLAIMS
-- =========================================================

ALTER TABLE public.wallet_transactions
ADD COLUMN reward_claim_id UUID
    REFERENCES public.survey_reward_claims(id)
    ON DELETE RESTRICT;


-- Wallet session must belong to the transaction's user.

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_session_owner_fk
FOREIGN KEY (survey_session_id, user_id)
REFERENCES public.survey_sessions(id, user_id)
ON DELETE RESTRICT;


-- When a reward claim is attached, its user and session
-- must match the wallet transaction.

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_reward_claim_owner_session_fk
FOREIGN KEY (reward_claim_id, user_id, survey_session_id)
REFERENCES public.survey_reward_claims(id, user_id, survey_session_id)
ON DELETE RESTRICT;


-- Survey credits must identify both their claim and session.

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_survey_credit_requires_claim
CHECK (
    transaction_type <> 'survey_credit'
    OR (
        reward_claim_id IS NOT NULL
        AND survey_session_id IS NOT NULL
    )
);


-- Prevent multiple survey credits for one reward claim.

CREATE UNIQUE INDEX wallet_one_credit_per_reward_claim
ON public.wallet_transactions(reward_claim_id)
WHERE reward_claim_id IS NOT NULL
  AND transaction_type = 'survey_credit';


-- =========================================================
-- 6. DOCUMENT FINANCIAL BOUNDARIES
-- =========================================================

COMMENT ON TABLE public.survey_reward_claims IS
'Tracks provider-approved survey rewards, actual funding confirmation and wallet credit status.';

COMMENT ON TABLE public.mypinio_postback_events IS
'Stores verified MyPinio S2S events. Provider event IDs are unique to prevent duplicate processing.';

COMMENT ON TABLE public.provider_funding_reconciliations IS
'Records provider payments actually received and confirmed by Avenza.';

COMMENT ON TABLE public.provider_funding_allocations IS
'Allocates confirmed provider funding to individual survey reward claims.';

COMMENT ON COLUMN public.wallet_transactions.reward_claim_id IS
'Links a wallet credit to its originating survey reward claim.';


-- =========================================================
-- 7. FUNDING ALLOCATION VALIDATION
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_funding_allocation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    reconciliation_total NUMERIC(18, 6);
    reconciliation_status VARCHAR(20);
    reconciliation_provider VARCHAR(30);
    reconciliation_currency CHAR(3);

    claim_cpi NUMERIC(12, 6);
    claim_status VARCHAR(20);
    claim_provider VARCHAR(30);

    allocated_to_reconciliation NUMERIC(18, 6);
    allocated_to_claim NUMERIC(18, 6);
BEGIN

    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION
            'Funding allocations cannot be updated. Delete and recreate allocations while the reconciliation is draft.';
    END IF;


    IF TG_OP = 'DELETE' THEN

        SELECT status
        INTO reconciliation_status
        FROM public.provider_funding_reconciliations
        WHERE id = OLD.reconciliation_id
        FOR UPDATE;

        IF reconciliation_status IS DISTINCT FROM 'draft' THEN
            RAISE EXCEPTION
                'Allocations belonging to non-draft reconciliations cannot be deleted.';
        END IF;

        RETURN OLD;
    END IF;


    -- Lock the reconciliation so concurrent allocations
    -- cannot exceed its payment amount.

    SELECT
        total_amount,
        status,
        provider,
        currency
    INTO
        reconciliation_total,
        reconciliation_status,
        reconciliation_provider,
        reconciliation_currency
    FROM public.provider_funding_reconciliations
    WHERE id = NEW.reconciliation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Funding reconciliation does not exist.';
    END IF;


    -- Lock the claim so concurrent allocations from
    -- different reconciliations cannot overfund it.

    SELECT
        publisher_cpi_usd,
        provider_status,
        provider
    INTO
        claim_cpi,
        claim_status,
        claim_provider
    FROM public.survey_reward_claims
    WHERE id = NEW.reward_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Reward claim does not exist.';
    END IF;


    IF reconciliation_status <> 'draft' THEN
        RAISE EXCEPTION
            'Allocations can only be added to draft reconciliations.';
    END IF;


    IF claim_status <> 'approved' THEN
        RAISE EXCEPTION
            'Only provider-approved claims can receive funding allocations.';
    END IF;


    IF reconciliation_provider <> claim_provider THEN
        RAISE EXCEPTION
            'Funding provider does not match reward claim provider.';
    END IF;


    IF reconciliation_currency <> 'USD' THEN
        RAISE EXCEPTION
            'Only USD funding reconciliations are supported.';
    END IF;


    SELECT COALESCE(SUM(allocated_amount_usd), 0)
    INTO allocated_to_reconciliation
    FROM public.provider_funding_allocations
    WHERE reconciliation_id = NEW.reconciliation_id;

    IF allocated_to_reconciliation + NEW.allocated_amount_usd
        > reconciliation_total THEN

        RAISE EXCEPTION
            'Allocations exceed the reconciliation payment amount.';
    END IF;


    SELECT COALESCE(SUM(allocated_amount_usd), 0)
    INTO allocated_to_claim
    FROM public.provider_funding_allocations
    WHERE reward_claim_id = NEW.reward_claim_id;

    IF allocated_to_claim + NEW.allocated_amount_usd > claim_cpi THEN

        RAISE EXCEPTION
            'Allocations exceed the survey publisher revenue.';
    END IF;


    RETURN NEW;
END;
$$;


CREATE TRIGGER funding_allocation_validation
BEFORE INSERT OR UPDATE OR DELETE
ON public.provider_funding_allocations
FOR EACH ROW
EXECUTE FUNCTION public.validate_funding_allocation();


-- =========================================================
-- 8. AUTOMATIC REWARD FUNDING STATUS
-- =========================================================

CREATE OR REPLACE FUNCTION public.refresh_reward_funding_status(
    target_claim_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    claim_cpi NUMERIC(12, 6);
    claim_status VARCHAR(20);
    current_funding_status VARCHAR(20);

    confirmed_allocations NUMERIC(18, 6);
    final_received_at TIMESTAMPTZ;
BEGIN

    SELECT
        publisher_cpi_usd,
        provider_status,
        funding_status
    INTO
        claim_cpi,
        claim_status,
        current_funding_status
    FROM public.survey_reward_claims
    WHERE id = target_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;


    -- Funding confirmation is historical.
    -- Never erase a confirmed receipt merely because
    -- a provider later sends a reversal event.

    IF current_funding_status = 'confirmed' THEN
        RETURN;
    END IF;


    SELECT
        COALESCE(SUM(a.allocated_amount_usd), 0),
        MAX(r.received_at)
    INTO
        confirmed_allocations,
        final_received_at
    FROM public.provider_funding_allocations a
    JOIN public.provider_funding_reconciliations r
      ON r.id = a.reconciliation_id
    WHERE a.reward_claim_id = target_claim_id
      AND r.status = 'confirmed';


    IF claim_status = 'approved'
       AND confirmed_allocations >= claim_cpi THEN

        UPDATE public.survey_reward_claims
        SET
            funding_status = 'confirmed',
            funds_received_at = final_received_at,
            updated_at = NOW()
        WHERE id = target_claim_id;

    END IF;

END;
$$;


-- =========================================================
-- 9. VALIDATE FUNDING CONFIRMATION
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_reward_funding_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    confirmed_allocations NUMERIC(18, 6);
BEGIN

    IF NEW.funding_status = 'confirmed' THEN

        IF NEW.provider_status <> 'approved' THEN
            RAISE EXCEPTION
                'A reward must be provider-approved before funding confirmation.';
        END IF;


        IF NEW.funds_received_at IS NULL THEN
            RAISE EXCEPTION
                'Funding confirmation requires a funds-received timestamp.';
        END IF;


        SELECT COALESCE(SUM(a.allocated_amount_usd), 0)
        INTO confirmed_allocations
        FROM public.provider_funding_allocations a
        JOIN public.provider_funding_reconciliations r
          ON r.id = a.reconciliation_id
        WHERE a.reward_claim_id = NEW.id
          AND r.status = 'confirmed';


        IF confirmed_allocations < NEW.publisher_cpi_usd THEN
            RAISE EXCEPTION
                'Confirmed allocations do not cover the full publisher CPI.';
        END IF;

    END IF;

    RETURN NEW;
END;
$$;


CREATE TRIGGER reward_funding_status_validation
BEFORE INSERT OR UPDATE OF funding_status
ON public.survey_reward_claims
FOR EACH ROW
EXECUTE FUNCTION public.validate_reward_funding_status();


-- =========================================================
-- 10. REFRESH FUNDING AFTER PROVIDER APPROVAL
-- =========================================================

CREATE OR REPLACE FUNCTION public.reward_claim_approval_funding_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    IF NEW.provider_status = 'approved'
       AND OLD.provider_status IS DISTINCT FROM NEW.provider_status THEN

        PERFORM public.refresh_reward_funding_status(NEW.id);

    END IF;

    RETURN NEW;
END;
$$;


CREATE TRIGGER reward_claim_approval_funding
AFTER UPDATE OF provider_status
ON public.survey_reward_claims
FOR EACH ROW
EXECUTE FUNCTION public.reward_claim_approval_funding_trigger();


-- =========================================================
-- 11. REFRESH FUNDING AFTER PAYMENT CONFIRMATION
-- =========================================================

CREATE OR REPLACE FUNCTION public.reconciliation_confirmation_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    affected_claim RECORD;
BEGIN

    IF NEW.status = 'confirmed'
       AND OLD.status IS DISTINCT FROM NEW.status THEN

        FOR affected_claim IN
            SELECT DISTINCT reward_claim_id
            FROM public.provider_funding_allocations
            WHERE reconciliation_id = NEW.id
        LOOP

            PERFORM public.refresh_reward_funding_status(
                affected_claim.reward_claim_id
            );

        END LOOP;

    END IF;

    RETURN NEW;
END;
$$;


CREATE TRIGGER reconciliation_confirmation_funding
AFTER UPDATE OF status
ON public.provider_funding_reconciliations
FOR EACH ROW
EXECUTE FUNCTION public.reconciliation_confirmation_trigger();


-- =========================================================
-- 12. PROTECT FINANCIAL RECONCILIATIONS
-- =========================================================

CREATE OR REPLACE FUNCTION public.protect_funding_reconciliation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    IF TG_OP = 'DELETE' THEN

        IF OLD.status IN ('confirmed', 'voided') THEN
            RAISE EXCEPTION
                'Confirmed or voided reconciliations cannot be deleted.';
        END IF;


        IF EXISTS (
            SELECT 1
            FROM public.provider_funding_allocations
            WHERE reconciliation_id = OLD.id
        ) THEN

            RAISE EXCEPTION
                'Remove draft allocations before deleting a reconciliation.';

        END IF;

        RETURN OLD;
    END IF;


    IF OLD.status IN ('confirmed', 'voided') THEN
        RAISE EXCEPTION
            'Confirmed or voided reconciliations cannot be modified.';
    END IF;


    IF EXISTS (
        SELECT 1
        FROM public.provider_funding_allocations
        WHERE reconciliation_id = OLD.id
    ) THEN

        IF NEW.total_amount IS DISTINCT FROM OLD.total_amount
           OR NEW.provider IS DISTINCT FROM OLD.provider
           OR NEW.currency IS DISTINCT FROM OLD.currency
           OR NEW.external_reference IS DISTINCT FROM OLD.external_reference
        THEN

            RAISE EXCEPTION
                'Financial reconciliation details cannot change after allocations exist.';

        END IF;


        IF NEW.status = 'voided' THEN
            RAISE EXCEPTION
                'Remove draft allocations before voiding a reconciliation.';
        END IF;

    END IF;


    IF NEW.status = 'confirmed'
       AND (
           NEW.received_at IS NULL
           OR NEW.confirmed_at IS NULL
           OR NEW.confirmed_by IS NULL
       ) THEN

        RAISE EXCEPTION
            'Funding confirmation requires receipt evidence and an administrator.';

    END IF;


    RETURN NEW;
END;
$$;


CREATE TRIGGER funding_reconciliation_protection
BEFORE UPDATE OR DELETE
ON public.provider_funding_reconciliations
FOR EACH ROW
EXECUTE FUNCTION public.protect_funding_reconciliation();


-- =========================================================
-- 13. PROTECT REWARD FINANCIAL SNAPSHOTS
-- =========================================================

CREATE OR REPLACE FUNCTION public.protect_reward_financial_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    IF (
        NEW.publisher_cpi_usd IS DISTINCT FROM OLD.publisher_cpi_usd
        OR NEW.user_reward_amount IS DISTINCT FROM OLD.user_reward_amount
        OR NEW.reward_unit_name IS DISTINCT FROM OLD.reward_unit_name
        OR NEW.provider IS DISTINCT FROM OLD.provider
        OR NEW.user_id IS DISTINCT FROM OLD.user_id
        OR NEW.survey_session_id IS DISTINCT FROM OLD.survey_session_id
    )
    AND EXISTS (
        SELECT 1
        FROM public.provider_funding_allocations
        WHERE reward_claim_id = OLD.id
    ) THEN

        RAISE EXCEPTION
            'Reward financial details cannot change after funding allocations exist.';

    END IF;


    RETURN NEW;
END;
$$;


CREATE TRIGGER reward_financial_snapshot_protection
BEFORE UPDATE
ON public.survey_reward_claims
FOR EACH ROW
EXECUTE FUNCTION public.protect_reward_financial_snapshot();


-- =========================================================
-- 14. VALIDATE WALLET CREDITS
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_survey_wallet_credit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    claim_user_id UUID;
    claim_reward NUMERIC(18, 6);
    claim_unit VARCHAR(30);

    claim_provider_status VARCHAR(20);
    claim_funding_status VARCHAR(20);
BEGIN

    IF NEW.transaction_type = 'survey_credit' THEN

        IF NEW.reward_claim_id IS NULL THEN
            RAISE EXCEPTION
                'Survey credits must reference a reward claim.';
        END IF;


        IF NEW.survey_session_id IS NULL THEN
            RAISE EXCEPTION
                'Survey credits must reference their originating survey session.';
        END IF;


        SELECT
            user_id,
            user_reward_amount,
            reward_unit_name,
            provider_status,
            funding_status
        INTO
            claim_user_id,
            claim_reward,
            claim_unit,
            claim_provider_status,
            claim_funding_status
        FROM public.survey_reward_claims
        WHERE id = NEW.reward_claim_id
        FOR UPDATE;


        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Reward claim does not exist.';
        END IF;


        IF NEW.user_id <> claim_user_id THEN
            RAISE EXCEPTION
                'Wallet user does not match reward claim owner.';
        END IF;


        IF NEW.amount <> claim_reward THEN
            RAISE EXCEPTION
                'Wallet credit does not match the approved reward amount.';
        END IF;


        IF NEW.unit <> claim_unit THEN
            RAISE EXCEPTION
                'Wallet reward unit does not match the approved claim.';
        END IF;


        IF claim_provider_status <> 'approved'
           OR claim_funding_status <> 'confirmed' THEN

            RAISE EXCEPTION
                'Survey reward is not eligible for wallet credit.';

        END IF;

    END IF;


    RETURN NEW;
END;
$$;


CREATE TRIGGER survey_wallet_credit_validation
BEFORE INSERT
ON public.wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_survey_wallet_credit();


-- =========================================================
-- 15. PROTECT THE WALLET LEDGER
-- =========================================================

CREATE OR REPLACE FUNCTION public.protect_wallet_ledger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    RAISE EXCEPTION
        'Wallet ledger entries cannot be updated or deleted. Use adjustment transactions.';

END;
$$;


CREATE TRIGGER wallet_ledger_immutability
BEFORE UPDATE OR DELETE
ON public.wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION public.protect_wallet_ledger();


-- =========================================================
-- END OF MIGRATION 008
-- =========================================================