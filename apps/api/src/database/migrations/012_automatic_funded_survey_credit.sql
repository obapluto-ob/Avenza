-- =========================================================
-- 012. AUTOMATIC CREDIT FOR APPROVED AND FUNDED SURVEYS
-- =========================================================

CREATE OR REPLACE FUNCTION public.credit_funded_survey_reward()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Credit only approved, fully funded claims awaiting their first credit.
    IF NEW.provider_status <> 'approved'
       OR NEW.funding_status <> 'confirmed'
       OR NEW.wallet_status <> 'pending' THEN
        RETURN NEW;
    END IF;

    -- Insert the initial wallet credit.
    INSERT INTO public.wallet_transactions (
        user_id,
        survey_session_id,
        reward_claim_id,
        transaction_type,
        amount,
        unit,
        idempotency_key,
        description,
        metadata
    )
    VALUES (
        NEW.user_id,
        NEW.survey_session_id,
        NEW.id,
        'survey_credit',
        NEW.user_reward_amount,
        NEW.reward_unit_name,
        'survey:initial:' || NEW.id::TEXT,
        'Approved and fully funded survey reward.',
        jsonb_build_object(
            'provider', NEW.provider,
            'reward_claim_id', NEW.id,
            'credit_reason', 'approved_and_funded'
        )
    );

    -- Update the claim only after the ledger insertion succeeds.
    UPDATE public.survey_reward_claims
    SET
        wallet_status = 'credited',
        credited_at = COALESCE(credited_at, NOW()),
        updated_at = NOW()
    WHERE id = NEW.id
      AND wallet_status = 'pending';

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Survey reward wallet status changed during automatic credit.';
    END IF;

    RETURN NEW;
END;
$$;


-- Trigger after either provider approval or funding confirmation.
CREATE TRIGGER survey_reward_claim_auto_credit
AFTER UPDATE OF provider_status, funding_status
ON public.survey_reward_claims
FOR EACH ROW
EXECUTE FUNCTION public.credit_funded_survey_reward();