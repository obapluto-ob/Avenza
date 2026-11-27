BEGIN;

DO $$
DECLARE
    test_user_id UUID;
    test_session_id UUID;
    test_claim_id UUID;
    test_reconciliation_id UUID;

    rejected BOOLEAN;
    actual_funding_status VARCHAR(20);
BEGIN

    -- =====================================================
    -- 1. CREATE TEMPORARY TEST USER
    -- =====================================================

    INSERT INTO public.users (
        username,
        display_name,
        account_status
    )
    VALUES (
        'fp_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
        'Funding Protection Test',
        'active'
    )
    RETURNING id INTO test_user_id;


    -- =====================================================
    -- 2. CREATE COMPLETED SURVEY SESSION
    -- =====================================================

    INSERT INTO public.survey_sessions (
        user_id,
        provider,
        provider_survey_id,
        status,
        publisher_cpi_usd,
        user_reward_amount,
        reward_unit_name,
        completed_at
    )
    VALUES (
        test_user_id,
        'mypinio',
        'funding-protection-test',
        'completed',
        1.00,
        70,
        'POINTS',
        NOW()
    )
    RETURNING id INTO test_session_id;


    -- =====================================================
    -- 3. CREATE AND APPROVE REWARD CLAIM
    -- =====================================================

    INSERT INTO public.survey_reward_claims (
        survey_session_id,
        user_id,
        provider,
        publisher_cpi_usd,
        user_reward_amount,
        reward_unit_name
    )
    VALUES (
        test_session_id,
        test_user_id,
        'mypinio',
        1.00,
        70,
        'POINTS'
    )
    RETURNING id INTO test_claim_id;

    UPDATE public.survey_reward_claims
    SET provider_status = 'approved'
    WHERE id = test_claim_id;


    -- =====================================================
    -- 4. CREATE PARTIAL FUNDING RECONCILIATION
    -- =====================================================

    INSERT INTO public.provider_funding_reconciliations (
        provider,
        external_reference,
        currency,
        total_amount,
        status
    )
    VALUES (
        'mypinio',
        'funding-protection-' || gen_random_uuid()::text,
        'USD',
        0.50,
        'draft'
    )
    RETURNING id INTO test_reconciliation_id;


    -- =====================================================
    -- 5. ALLOCATE ONLY 50% OF THE REQUIRED CPI
    -- =====================================================

    INSERT INTO public.provider_funding_allocations (
        reconciliation_id,
        reward_claim_id,
        allocated_amount_usd
    )
    VALUES (
        test_reconciliation_id,
        test_claim_id,
        0.50
    );

    RAISE NOTICE 'PASS: Partial funding allocation accepted.';


    -- =====================================================
    -- 6. TEST: ALLOCATION CANNOT EXCEED RECONCILIATION
    -- =====================================================

    rejected := FALSE;

    BEGIN
        INSERT INTO public.provider_funding_allocations (
            reconciliation_id,
            reward_claim_id,
            allocated_amount_usd
        )
        VALUES (
            test_reconciliation_id,
            test_claim_id,
            0.01
        );

    EXCEPTION WHEN OTHERS THEN
        rejected := TRUE;
        RAISE NOTICE 'Excess allocation rejected: %', SQLERRM;
    END;

    IF NOT rejected THEN
        RAISE EXCEPTION
            'FAIL: Allocation exceeded available reconciliation funds.';
    END IF;

    RAISE NOTICE 'PASS: Excess allocation was rejected.';


    -- =====================================================
    -- 7. CONFIRM PARTIAL PROVIDER FUNDING
    -- =====================================================

    UPDATE public.provider_funding_reconciliations
    SET
        status = 'confirmed',
        received_at = NOW(),
        confirmed_at = NOW(),
        confirmed_by = test_user_id
    WHERE id = test_reconciliation_id;


    -- =====================================================
    -- 8. VERIFY PARTIAL FUNDING DOES NOT UNLOCK CLAIM
    -- =====================================================

    SELECT funding_status
    INTO actual_funding_status
    FROM public.survey_reward_claims
    WHERE id = test_claim_id;

    IF actual_funding_status <> 'pending' THEN
        RAISE EXCEPTION
            'FAIL: Partial funding incorrectly changed claim status to %.',
            actual_funding_status;
    END IF;

    RAISE NOTICE 'PASS: Partial funding did not confirm the reward.';


    -- =====================================================
    -- 9. TEST: PARTIALLY FUNDED CLAIM CANNOT BE CREDITED
    -- =====================================================

    rejected := FALSE;

    BEGIN
        INSERT INTO public.wallet_transactions (
            user_id,
            survey_session_id,
            reward_claim_id,
            transaction_type,
            amount,
            unit,
            idempotency_key,
            description
        )
        VALUES (
            test_user_id,
            test_session_id,
            test_claim_id,
            'survey_credit',
            70,
            'POINTS',
            'funding-protection-premature-credit',
            'Partial funding credit protection test'
        );

    EXCEPTION WHEN OTHERS THEN
        rejected := TRUE;
        RAISE NOTICE 'Partial funding credit rejected: %', SQLERRM;
    END;

    IF NOT rejected THEN
        RAISE EXCEPTION
            'FAIL: Wallet accepted a reward with incomplete provider funding.';
    END IF;

    RAISE NOTICE 'PASS: Partially funded reward could not be credited.';


    -- =====================================================
    -- 10. TEST: CONFIRMED RECONCILIATION CANNOT BE UPDATED
    -- =====================================================

    rejected := FALSE;

    BEGIN
        UPDATE public.provider_funding_reconciliations
        SET notes = 'Attempted unauthorized modification'
        WHERE id = test_reconciliation_id;

    EXCEPTION WHEN OTHERS THEN
        rejected := TRUE;
        RAISE NOTICE 'Confirmed reconciliation update rejected: %', SQLERRM;
    END;

    IF NOT rejected THEN
        RAISE EXCEPTION
            'FAIL: Confirmed reconciliation was modified.';
    END IF;

    RAISE NOTICE 'PASS: Confirmed reconciliation cannot be updated.';


    -- =====================================================
    -- 11. TEST: CONFIRMED RECONCILIATION CANNOT BE DELETED
    -- =====================================================

    rejected := FALSE;

    BEGIN
        DELETE FROM public.provider_funding_reconciliations
        WHERE id = test_reconciliation_id;

    EXCEPTION WHEN OTHERS THEN
        rejected := TRUE;
        RAISE NOTICE 'Confirmed reconciliation deletion rejected: %', SQLERRM;
    END;

    IF NOT rejected THEN
        RAISE EXCEPTION
            'FAIL: Confirmed reconciliation was deleted.';
    END IF;

    RAISE NOTICE 'PASS: Confirmed reconciliation cannot be deleted.';


    -- =====================================================
    -- 12. TEST: CONFIRMED ALLOCATION CANNOT BE DELETED
    -- =====================================================

    rejected := FALSE;

    BEGIN
        DELETE FROM public.provider_funding_allocations
        WHERE reconciliation_id = test_reconciliation_id
          AND reward_claim_id = test_claim_id;

    EXCEPTION WHEN OTHERS THEN
        rejected := TRUE;
        RAISE NOTICE 'Confirmed allocation deletion rejected: %', SQLERRM;
    END;

    IF NOT rejected THEN
        RAISE EXCEPTION
            'FAIL: Allocation belonging to confirmed reconciliation was deleted.';
    END IF;

    RAISE NOTICE 'PASS: Confirmed funding allocation cannot be deleted.';


    -- =====================================================
    -- 13. FINAL ASSERTIONS
    -- =====================================================

    IF EXISTS (
        SELECT 1
        FROM public.wallet_transactions
        WHERE reward_claim_id = test_claim_id
    ) THEN
        RAISE EXCEPTION
            'FAIL: Unexpected wallet transaction exists.';
    END IF;

    RAISE NOTICE 'PASS: No premature wallet transaction was recorded.';
    RAISE NOTICE 'ALL FUNDING PROTECTION TESTS PASSED.';

END;
$$;

ROLLBACK;