-- =========================================================
-- AVENZA MIGRATION 013
-- Offerwall.GG integration
--
-- Migrations 001-012 remain unchanged.
--
-- DESIGN PRINCIPLES:
-- - Offerwall has its own financial workflow, completely
--   separate from MyPinio survey sessions.
-- - wallet_transactions gains two new types and a new
--   nullable FK column for Offerwall reward claims.
-- - All existing MyPinio triggers and constraints are
--   preserved and extended, not replaced.
-- - Wallet entries are immutable; reversals use
--   compensating transactions.
-- - Test callbacks are recorded but never credited.
-- =========================================================


-- =========================================================
-- 1. STABLE OFFERWALL USER IDENTIFIER
--
-- Maps an Avenza user to their stable Offerwall userId.
-- This is the opaque identifier we pass to Offerwall and
-- receive back in callbacks. Never expose internal UUIDs.
-- =========================================================

ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS offerwall_provider_id VARCHAR(100) UNIQUE;

CREATE INDEX IF NOT EXISTS users_offerwall_provider_id_idx
ON public.users(offerwall_provider_id)
WHERE offerwall_provider_id IS NOT NULL;


-- =========================================================
-- 2. OFFERWALL CALLBACK EVENT LEDGER
--
-- Every signature-verified postback is stored here before
-- any financial processing occurs. Idempotency is enforced
-- by the unique constraint on provider_transaction_id.
-- =========================================================

CREATE TABLE public.offerwall_postback_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Offerwall's transactionId — globally unique per event.
    provider_transaction_id VARCHAR(200) NOT NULL UNIQUE,

    -- The Avenza user resolved from the callback userId.
    user_id UUID
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    -- Raw callback fields preserved for audit.
    provider_user_id VARCHAR(200) NOT NULL,
    offer_id VARCHAR(200) NOT NULL,
    offer_name TEXT NOT NULL,
    goal_id VARCHAR(200) NOT NULL,
    currency_amount NUMERIC(18, 6) NOT NULL
        CHECK (currency_amount >= 0),
    currency_name VARCHAR(50) NOT NULL,
    payout_usd NUMERIC(12, 6) NOT NULL
        CHECK (payout_usd >= 0),

    -- 'credited' or 'reversed'
    status VARCHAR(20) NOT NULL
        CHECK (status IN ('credited', 'reversed')),

    is_test BOOLEAN NOT NULL DEFAULT FALSE,

    provider_timestamp BIGINT,

    signature_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Verified conversion data from the authenticated API.
    -- NULL until verification completes.
    verified_at TIMESTAMPTZ,
    verified_currency_amount NUMERIC(18, 6),
    verified_payout_usd NUMERIC(12, 6),
    verified_status VARCHAR(20),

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

    -- Link to the reward claim created by this event.
    reward_claim_id UUID,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX offerwall_events_user_idx
ON public.offerwall_postback_events(user_id, created_at DESC)
WHERE user_id IS NOT NULL;

CREATE INDEX offerwall_events_processing_idx
ON public.offerwall_postback_events(processing_status, created_at);

CREATE INDEX offerwall_events_offer_idx
ON public.offerwall_postback_events(offer_id, created_at DESC);


-- =========================================================
-- 3. OFFERWALL REWARD CLAIMS
--
-- One claim per credited conversion. Reversals are handled
-- via wallet_status transitions and compensating ledger
-- entries, not by deleting or updating claims.
-- =========================================================

CREATE TABLE public.offerwall_reward_claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    -- The postback event that created this claim.
    postback_event_id UUID NOT NULL UNIQUE
        REFERENCES public.offerwall_postback_events(id)
        ON DELETE RESTRICT,

    -- Offerwall's stable transaction identifier.
    provider_transaction_id VARCHAR(200) NOT NULL UNIQUE,

    offer_id VARCHAR(200) NOT NULL,
    offer_name TEXT NOT NULL,
    goal_id VARCHAR(200) NOT NULL,

    -- Reward in the virtual currency Offerwall configured.
    currency_amount NUMERIC(18, 6) NOT NULL
        CHECK (currency_amount > 0),
    currency_name VARCHAR(50) NOT NULL
        CHECK (LENGTH(TRIM(currency_name)) > 0),

    -- USD payout as verified by the authenticated API.
    verified_payout_usd NUMERIC(12, 6) NOT NULL
        CHECK (verified_payout_usd > 0),

    -- Provider approval state.
    provider_status VARCHAR(20) NOT NULL DEFAULT 'approved'
        CHECK (provider_status IN ('approved', 'reversed')),

    -- Funding reconciliation state.
    funding_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (funding_status IN ('pending', 'confirmed', 'voided')),

    -- Wallet credit state.
    wallet_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (wallet_status IN ('pending', 'credited', 'reversed')),

    credited_at TIMESTAMPTZ,
    reversed_at TIMESTAMPTZ,
    funds_received_at TIMESTAMPTZ,

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- A credited claim must be approved and funded.
    CONSTRAINT offerwall_claim_credit_integrity
        CHECK (
            wallet_status <> 'credited'
            OR (
                credited_at IS NOT NULL
                AND provider_status IN ('approved', 'reversed')
                AND funding_status = 'confirmed'
            )
        ),

    CONSTRAINT offerwall_claim_reversal_timestamp
        CHECK (
            wallet_status <> 'reversed'
            OR reversed_at IS NOT NULL
        ),

    CONSTRAINT offerwall_claim_funding_timestamp
        CHECK (
            funding_status <> 'confirmed'
            OR funds_received_at IS NOT NULL
        )
);

CREATE INDEX offerwall_claims_user_idx
ON public.offerwall_reward_claims(user_id, created_at DESC);

CREATE INDEX offerwall_claims_provider_status_idx
ON public.offerwall_reward_claims(provider_status, created_at DESC);

CREATE INDEX offerwall_claims_funding_status_idx
ON public.offerwall_reward_claims(funding_status, created_at DESC);

CREATE INDEX offerwall_claims_wallet_status_idx
ON public.offerwall_reward_claims(wallet_status, created_at DESC);


-- Back-reference from event to claim.
ALTER TABLE public.offerwall_postback_events
ADD CONSTRAINT offerwall_events_claim_fk
FOREIGN KEY (reward_claim_id)
REFERENCES public.offerwall_reward_claims(id)
ON DELETE RESTRICT;


-- =========================================================
-- 4. OFFERWALL FUNDING RECONCILIATIONS
--
-- Mirrors the MyPinio reconciliation workflow.
-- Administrator must confirm before wallet credits release.
-- =========================================================

CREATE TABLE public.offerwall_funding_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    external_reference VARCHAR(200) NOT NULL UNIQUE,

    currency CHAR(3) NOT NULL DEFAULT 'USD'
        CHECK (currency = 'USD'),

    total_amount NUMERIC(18, 6) NOT NULL
        CHECK (total_amount > 0),

    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'confirmed', 'voided')),

    received_at TIMESTAMPTZ,
    confirmed_at TIMESTAMPTZ,

    confirmed_by UUID
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    notes TEXT,

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT offerwall_reconciliation_confirmation_fields
        CHECK (
            status <> 'confirmed'
            OR (
                received_at IS NOT NULL
                AND confirmed_at IS NOT NULL
                AND confirmed_by IS NOT NULL
            )
        )
);

CREATE INDEX offerwall_reconciliations_status_idx
ON public.offerwall_funding_reconciliations(status, created_at DESC);


-- =========================================================
-- 5. OFFERWALL FUNDING ALLOCATIONS
-- =========================================================

CREATE TABLE public.offerwall_funding_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    reconciliation_id UUID NOT NULL
        REFERENCES public.offerwall_funding_reconciliations(id)
        ON DELETE RESTRICT,

    reward_claim_id UUID NOT NULL
        REFERENCES public.offerwall_reward_claims(id)
        ON DELETE RESTRICT,

    allocated_amount_usd NUMERIC(18, 6) NOT NULL
        CHECK (allocated_amount_usd > 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT offerwall_allocation_unique
        UNIQUE (reconciliation_id, reward_claim_id)
);

CREATE INDEX offerwall_allocations_claim_idx
ON public.offerwall_funding_allocations(reward_claim_id);


-- =========================================================
-- 6. EXTEND wallet_transactions FOR OFFERWALL
--
-- Add a nullable FK to offerwall_reward_claims.
-- Add two new transaction types.
-- Existing MyPinio types and constraints are preserved.
-- =========================================================

ALTER TABLE public.wallet_transactions
ADD COLUMN offerwall_reward_claim_id UUID
    REFERENCES public.offerwall_reward_claims(id)
    ON DELETE RESTRICT;

CREATE INDEX wallet_offerwall_claim_idx
ON public.wallet_transactions(offerwall_reward_claim_id)
WHERE offerwall_reward_claim_id IS NOT NULL;


-- Extend the transaction type constraint to include
-- Offerwall types while keeping all existing types.

ALTER TABLE public.wallet_transactions
DROP CONSTRAINT wallet_transactions_transaction_type_check;

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_transactions_transaction_type_check
CHECK (
    transaction_type IN (
        -- MyPinio (existing, unchanged)
        'survey_credit',
        'withdrawal_debit',
        'reversal',
        'adjustment_credit',
        'adjustment_debit',
        'survey_reinstatement_credit',
        -- Offerwall (new)
        'offerwall_credit',
        'offerwall_reversal'
    )
);


-- Offerwall credits must reference their claim.

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_offerwall_credit_requires_claim
CHECK (
    transaction_type <> 'offerwall_credit'
    OR offerwall_reward_claim_id IS NOT NULL
);

-- Offerwall reversals must reference their claim.

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_offerwall_reversal_requires_claim
CHECK (
    transaction_type <> 'offerwall_reversal'
    OR offerwall_reward_claim_id IS NOT NULL
);

-- Offerwall transactions must not reference a survey session.

ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_offerwall_no_survey_session
CHECK (
    transaction_type NOT IN ('offerwall_credit', 'offerwall_reversal')
    OR survey_session_id IS NULL
);


-- =========================================================
-- 7. VALIDATE OFFERWALL WALLET CREDITS
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_offerwall_wallet_credit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    claim_user_id UUID;
    claim_amount NUMERIC(18, 6);
    claim_unit VARCHAR(50);
    claim_provider_status VARCHAR(20);
    claim_funding_status VARCHAR(20);
BEGIN

    IF NEW.transaction_type <> 'offerwall_credit' THEN
        RETURN NEW;
    END IF;

    IF NEW.offerwall_reward_claim_id IS NULL THEN
        RAISE EXCEPTION
            'Offerwall credits must reference a reward claim.';
    END IF;

    IF NEW.survey_session_id IS NOT NULL THEN
        RAISE EXCEPTION
            'Offerwall credits must not reference a survey session.';
    END IF;

    SELECT
        user_id,
        currency_amount,
        currency_name,
        provider_status,
        funding_status
    INTO
        claim_user_id,
        claim_amount,
        claim_unit,
        claim_provider_status,
        claim_funding_status
    FROM public.offerwall_reward_claims
    WHERE id = NEW.offerwall_reward_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Offerwall reward claim does not exist.';
    END IF;

    IF NEW.user_id <> claim_user_id THEN
        RAISE EXCEPTION
            'Wallet user does not match Offerwall reward claim owner.';
    END IF;

    IF NEW.amount <> claim_amount THEN
        RAISE EXCEPTION
            'Wallet credit amount does not match the Offerwall reward.';
    END IF;

    IF NEW.unit <> claim_unit THEN
        RAISE EXCEPTION
            'Wallet credit unit does not match the Offerwall reward.';
    END IF;

    IF claim_provider_status <> 'approved'
       OR claim_funding_status <> 'confirmed' THEN
        RAISE EXCEPTION
            'Offerwall reward is not approved and fully funded.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER offerwall_wallet_credit_validation
BEFORE INSERT
ON public.wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_offerwall_wallet_credit();


-- =========================================================
-- 8. VALIDATE OFFERWALL WALLET REVERSALS
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_offerwall_wallet_reversal()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    claim_user_id UUID;
    claim_amount NUMERIC(18, 6);
    claim_unit VARCHAR(50);
    claim_provider_status VARCHAR(20);
    claim_wallet_status VARCHAR(20);

    total_credits INTEGER;
    total_reversals INTEGER;
BEGIN

    IF NEW.transaction_type <> 'offerwall_reversal' THEN
        RETURN NEW;
    END IF;

    IF NEW.offerwall_reward_claim_id IS NULL THEN
        RAISE EXCEPTION
            'Offerwall reversals must reference a reward claim.';
    END IF;

    SELECT
        user_id,
        currency_amount,
        currency_name,
        provider_status,
        wallet_status
    INTO
        claim_user_id,
        claim_amount,
        claim_unit,
        claim_provider_status,
        claim_wallet_status
    FROM public.offerwall_reward_claims
    WHERE id = NEW.offerwall_reward_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Offerwall reward claim does not exist.';
    END IF;

    IF NEW.user_id <> claim_user_id THEN
        RAISE EXCEPTION
            'Reversal user does not match Offerwall reward claim owner.';
    END IF;

    IF NEW.amount <> claim_amount
       OR NEW.unit <> claim_unit THEN
        RAISE EXCEPTION
            'Reversal amount or unit does not match the original Offerwall reward.';
    END IF;

    IF claim_provider_status <> 'reversed'
       OR claim_wallet_status <> 'credited' THEN
        RAISE EXCEPTION
            'Only a credited Offerwall reward with a confirmed provider reversal can be debited.';
    END IF;

    SELECT
        COUNT(*) FILTER (
            WHERE transaction_type = 'offerwall_credit'
        )::INTEGER,
        COUNT(*) FILTER (
            WHERE transaction_type = 'offerwall_reversal'
        )::INTEGER
    INTO
        total_credits,
        total_reversals
    FROM public.wallet_transactions
    WHERE offerwall_reward_claim_id = NEW.offerwall_reward_claim_id;

    IF total_credits <= total_reversals THEN
        RAISE EXCEPTION
            'Cannot reverse an Offerwall reward without an outstanding wallet credit.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER offerwall_wallet_reversal_validation
BEFORE INSERT
ON public.wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_offerwall_wallet_reversal();


-- =========================================================
-- 9. OFFERWALL FUNDING STATUS REFRESH
-- =========================================================

CREATE OR REPLACE FUNCTION public.refresh_offerwall_funding_status(
    target_claim_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    claim_payout NUMERIC(12, 6);
    claim_provider_status VARCHAR(20);
    current_funding_status VARCHAR(20);

    confirmed_allocations NUMERIC(18, 6);
    final_received_at TIMESTAMPTZ;
BEGIN

    SELECT
        verified_payout_usd,
        provider_status,
        funding_status
    INTO
        claim_payout,
        claim_provider_status,
        current_funding_status
    FROM public.offerwall_reward_claims
    WHERE id = target_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    -- Funding confirmation is historical — never erase it.
    IF current_funding_status = 'confirmed' THEN
        RETURN;
    END IF;

    SELECT
        COALESCE(SUM(a.allocated_amount_usd), 0),
        MAX(r.received_at)
    INTO
        confirmed_allocations,
        final_received_at
    FROM public.offerwall_funding_allocations a
    JOIN public.offerwall_funding_reconciliations r
      ON r.id = a.reconciliation_id
    WHERE a.reward_claim_id = target_claim_id
      AND r.status = 'confirmed';

    IF claim_provider_status = 'approved'
       AND confirmed_allocations >= claim_payout THEN

        UPDATE public.offerwall_reward_claims
        SET
            funding_status = 'confirmed',
            funds_received_at = final_received_at,
            updated_at = NOW()
        WHERE id = target_claim_id;

    END IF;

END;
$$;


-- =========================================================
-- 10. AUTO-CREDIT AFTER FUNDING CONFIRMATION
-- =========================================================

CREATE OR REPLACE FUNCTION public.credit_funded_offerwall_reward()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    IF NEW.provider_status <> 'approved'
       OR NEW.funding_status <> 'confirmed'
       OR NEW.wallet_status <> 'pending' THEN
        RETURN NEW;
    END IF;

    INSERT INTO public.wallet_transactions (
        user_id,
        offerwall_reward_claim_id,
        transaction_type,
        amount,
        unit,
        idempotency_key,
        description,
        metadata
    )
    VALUES (
        NEW.user_id,
        NEW.id,
        'offerwall_credit',
        NEW.currency_amount,
        NEW.currency_name,
        'offerwall:initial:' || NEW.id::TEXT,
        'Approved and fully funded Offerwall reward.',
        jsonb_build_object(
            'provider', 'offerwall',
            'reward_claim_id', NEW.id,
            'offer_id', NEW.offer_id,
            'credit_reason', 'approved_and_funded'
        )
    );

    UPDATE public.offerwall_reward_claims
    SET
        wallet_status = 'credited',
        credited_at = COALESCE(credited_at, NOW()),
        updated_at = NOW()
    WHERE id = NEW.id
      AND wallet_status = 'pending';

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Offerwall reward wallet status changed during automatic credit.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER offerwall_reward_claim_auto_credit
AFTER UPDATE OF provider_status, funding_status
ON public.offerwall_reward_claims
FOR EACH ROW
EXECUTE FUNCTION public.credit_funded_offerwall_reward();


-- =========================================================
-- 11. TRIGGER FUNDING REFRESH AFTER RECONCILIATION CONFIRM
-- =========================================================

CREATE OR REPLACE FUNCTION public.offerwall_reconciliation_confirmation_trigger()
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
            FROM public.offerwall_funding_allocations
            WHERE reconciliation_id = NEW.id
        LOOP
            PERFORM public.refresh_offerwall_funding_status(
                affected_claim.reward_claim_id
            );
        END LOOP;

    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER offerwall_reconciliation_confirmation_funding
AFTER UPDATE OF status
ON public.offerwall_funding_reconciliations
FOR EACH ROW
EXECUTE FUNCTION public.offerwall_reconciliation_confirmation_trigger();


-- =========================================================
-- 12. PROTECT OFFERWALL RECONCILIATIONS
-- =========================================================

CREATE OR REPLACE FUNCTION public.protect_offerwall_reconciliation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN

    IF TG_OP = 'DELETE' THEN
        IF OLD.status IN ('confirmed', 'voided') THEN
            RAISE EXCEPTION
                'Confirmed or voided Offerwall reconciliations cannot be deleted.';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.offerwall_funding_allocations
            WHERE reconciliation_id = OLD.id
        ) THEN
            RAISE EXCEPTION
                'Remove draft allocations before deleting an Offerwall reconciliation.';
        END IF;

        RETURN OLD;
    END IF;

    IF OLD.status IN ('confirmed', 'voided') THEN
        RAISE EXCEPTION
            'Confirmed or voided Offerwall reconciliations cannot be modified.';
    END IF;

    IF NEW.status = 'confirmed'
       AND (
           NEW.received_at IS NULL
           OR NEW.confirmed_at IS NULL
           OR NEW.confirmed_by IS NULL
       ) THEN
        RAISE EXCEPTION
            'Offerwall funding confirmation requires receipt evidence and an administrator.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER offerwall_reconciliation_protection
BEFORE UPDATE OR DELETE
ON public.offerwall_funding_reconciliations
FOR EACH ROW
EXECUTE FUNCTION public.protect_offerwall_reconciliation();


-- =========================================================
-- 13. VALIDATE OFFERWALL FUNDING ALLOCATIONS
-- =========================================================

CREATE OR REPLACE FUNCTION public.validate_offerwall_funding_allocation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    reconciliation_total NUMERIC(18, 6);
    reconciliation_status VARCHAR(20);

    claim_payout NUMERIC(12, 6);
    claim_provider_status VARCHAR(20);

    allocated_to_reconciliation NUMERIC(18, 6);
    allocated_to_claim NUMERIC(18, 6);
BEGIN

    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION
            'Offerwall funding allocations cannot be updated.';
    END IF;

    IF TG_OP = 'DELETE' THEN
        SELECT status
        INTO reconciliation_status
        FROM public.offerwall_funding_reconciliations
        WHERE id = OLD.reconciliation_id
        FOR UPDATE;

        IF reconciliation_status IS DISTINCT FROM 'draft' THEN
            RAISE EXCEPTION
                'Allocations belonging to non-draft reconciliations cannot be deleted.';
        END IF;

        RETURN OLD;
    END IF;

    SELECT total_amount, status
    INTO reconciliation_total, reconciliation_status
    FROM public.offerwall_funding_reconciliations
    WHERE id = NEW.reconciliation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Offerwall funding reconciliation does not exist.';
    END IF;

    SELECT verified_payout_usd, provider_status
    INTO claim_payout, claim_provider_status
    FROM public.offerwall_reward_claims
    WHERE id = NEW.reward_claim_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Offerwall reward claim does not exist.';
    END IF;

    IF reconciliation_status <> 'draft' THEN
        RAISE EXCEPTION
            'Allocations can only be added to draft reconciliations.';
    END IF;

    IF claim_provider_status <> 'approved' THEN
        RAISE EXCEPTION
            'Only provider-approved Offerwall claims can receive funding allocations.';
    END IF;

    SELECT COALESCE(SUM(allocated_amount_usd), 0)
    INTO allocated_to_reconciliation
    FROM public.offerwall_funding_allocations
    WHERE reconciliation_id = NEW.reconciliation_id;

    IF allocated_to_reconciliation + NEW.allocated_amount_usd
        > reconciliation_total THEN
        RAISE EXCEPTION
            'Offerwall allocations exceed the reconciliation payment amount.';
    END IF;

    SELECT COALESCE(SUM(allocated_amount_usd), 0)
    INTO allocated_to_claim
    FROM public.offerwall_funding_allocations
    WHERE reward_claim_id = NEW.reward_claim_id;

    IF allocated_to_claim + NEW.allocated_amount_usd > claim_payout THEN
        RAISE EXCEPTION
            'Offerwall allocations exceed the verified payout for this claim.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER offerwall_funding_allocation_validation
BEFORE INSERT OR UPDATE OR DELETE
ON public.offerwall_funding_allocations
FOR EACH ROW
EXECUTE FUNCTION public.validate_offerwall_funding_allocation();


-- =========================================================
-- COMMENTS
-- =========================================================

COMMENT ON TABLE public.offerwall_postback_events IS
'Stores every signature-verified Offerwall.GG postback. provider_transaction_id is unique to prevent duplicate processing.';

COMMENT ON TABLE public.offerwall_reward_claims IS
'Tracks Offerwall provider-approved rewards, funding confirmation, and wallet credit status.';

COMMENT ON TABLE public.offerwall_funding_reconciliations IS
'Records Offerwall payments actually received and confirmed by an Avenza administrator.';

COMMENT ON TABLE public.offerwall_funding_allocations IS
'Allocates confirmed Offerwall funding to individual reward claims.';

COMMENT ON COLUMN public.wallet_transactions.offerwall_reward_claim_id IS
'Links an Offerwall wallet entry to its originating reward claim. Mutually exclusive with survey_session_id for Offerwall transaction types.';

COMMENT ON COLUMN public.users.offerwall_provider_id IS
'Stable opaque identifier passed to Offerwall as userId. Never expose the internal UUID.';

-- =========================================================
-- END OF MIGRATION 013
-- =========================================================
