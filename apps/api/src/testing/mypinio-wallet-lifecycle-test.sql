BEGIN;

DO $$
DECLARE
    test_user_id UUID;
    test_session_id UUID;
    test_claim_id UUID;
    test_reconciliation_id UUID;

    rejected BOOLEAN;
    transaction_count INTEGER;
    final_wallet_status VARCHAR(20);
    final_provider_status VARCHAR(20);
    final_funding_status VARCHAR(20);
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
        'wt_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
        'Wallet Lifecycle Test',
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
        'wallet-lifecycle-test',
        'completed',
        1.00,
        70,
        'POINTS',
        NOW()
    )
    RETURNING id INTO test_session_id;


    -- =====================================================
    -- 3. CREATE PENDING REWARD CLAIM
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


    -- =====================================================
    -- 4. APPROVE PROVIDER REWARD
    -- Funding has NOT yet been confirmed.
    -- =====================================================

    UPDATE public.survey_reward_claims
    SET provider_status = 'approved'
    WHERE id = test_claim_id;


    -- =====================================================
    -- 5. TEST: CREDIT BEFORE FUNDING MUST FAIL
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
            'wallet-test-premature-credit',
            'Premature credit test'
        );

    EXCEPTION WHEN OTHERS THEN
        rejected := TRUE;
        RAISE NOTICE 'Premature credit rejected: %', SQLERRM;
    END;

    IF NOT rejected THEN
        RAISE EXCEPTION
            'FAIL: Wallet accepted a credit before funding confirmation.';
    END IF;

    RAISE NOTICE 'PASS: Credit before funding was rejected.';


    -- =====================================================
    -- 6. CREATE PROVIDER FUNDING RECONCILIATION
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
        'wallet-test-' || gen_random_uuid()::text,
        'USD',
        1.00,
        'draft'
    )
    RETURNING id INTO test_reconciliation_id;


    -- =====================================================
    -- 7. ALLOCATE FULL PROVIDER CPI
    -- =====================================================

    INSERT INTO public.provider_funding_allocations (
        reconciliation_id,
        reward_claim_id,
        allocated_amount_usd
    )
    VALUES (
        test_reconciliation_id,
        test_claim_id,
        1.00
    );


    -- =====================================================
    -- 8. CONFIRM PROVIDER FUNDING
    -- The database trigger should confirm the claim.
    -- =====================================================

    UPDATE public.provider_funding_reconciliations
    SET
        status = 'confirmed',
        received_at = NOW(),
        confirmed_at = NOW(),
        confirmed_by = test_user_id
    WHERE id = test_reconciliation_id;


    SELECT funding_status
    INTO final_funding_status
    FROM public.survey_reward_claims
    WHERE id = test_claim_id;

    IF final_funding_status <> 'confirmed' THEN
        RAISE EXCEPTION
            'FAIL: Funding trigger did not confirm the reward claim.';
    END IF;

    RAISE NOTICE 'PASS: Provider funding automatically confirmed.';


        -- =====================================================
    -- 9. VERIFY AUTOMATIC SURVEY CREDIT
    -- Migration 012 creates the credit automatically.
    -- =====================================================

    SELECT COUNT(*)
    INTO transaction_count
    FROM public.wallet_transactions
    WHERE reward_claim_id = test_claim_id
      AND transaction_type = 'survey_credit';

    IF transaction_count <> 1 THEN
        RAISE EXCEPTION
            'FAIL: Expected exactly one automatic survey credit, found %.',
            transaction_count;
    END IF;

    SELECT wallet_status
    INTO final_wallet_status
    FROM public.survey_reward_claims
    WHERE id = test_claim_id;

    IF final_wallet_status <> 'credited' THEN
        RAISE EXCEPTION
            'FAIL: Automatic credit did not update wallet status. Found %.',
            final_wallet_status;
    END IF;

    RAISE NOTICE 'PASS: Funding confirmation automatically created one wallet credit.';
    RAISE NOTICE 'PASS: Reward claim automatically marked credited.';

    -- =====================================================
    -- 10. FIRST PROVIDER REVERSAL
    -- =====================================================

    UPDATE public.survey_reward_claims
    SET provider_status = 'reversed'
    WHERE id = test_claim_id;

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
        'reversal',
        70,
        'POINTS',
        'wallet-test-first-reversal',
        'Provider reward reversal'
    );


    UPDATE public.survey_reward_claims
    SET
        wallet_status = 'reversed',
        reversed_at = NOW()
    WHERE id = test_claim_id;

    RAISE NOTICE 'PASS: First reward reversal accepted.';


    -- =====================================================
    -- 11. TEST: DUPLICATE REVERSAL MUST FAIL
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
            'reversal',
            70,
            'POINTS',
            'wallet-test-duplicate-reversal',
            'Duplicate reversal test'
        );

    EXCEPTION WHEN OTHERS THEN
        rejected := TRUE;
        RAISE NOTICE 'Duplicate reversal rejected: %', SQLERRM;
    END;

    IF NOT rejected THEN
        RAISE EXCEPTION
            'FAIL: Duplicate reversal was accepted.';
    END IF;

    RAISE NOTICE 'PASS: Duplicate reversal rejected.';


    -- =====================================================
    -- 12. PROVIDER REINSTATEMENT
    -- =====================================================

    UPDATE public.survey_reward_claims
    SET provider_status = 'approved'
    WHERE id = test_claim_id;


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
        'survey_reinstatement_credit',
        70,
        'POINTS',
        'wallet-test-reinstatement',
        'Provider reward reinstatement'
    );


    UPDATE public.survey_reward_claims
    SET
        wallet_status = 'credited',
        credited_at = NOW()
    WHERE id = test_claim_id;

    RAISE NOTICE 'PASS: Provider reinstatement accepted.';


    -- =====================================================
    -- 13. SECOND REVERSAL AFTER REINSTATEMENT
    -- =====================================================

    UPDATE public.survey_reward_claims
    SET provider_status = 'reversed'
    WHERE id = test_claim_id;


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
        'reversal',
        70,
        'POINTS',
        'wallet-test-second-reversal',
        'Second provider reward reversal'
    );


    UPDATE public.survey_reward_claims
    SET
        wallet_status = 'reversed',
        reversed_at = NOW()
    WHERE id = test_claim_id;

    RAISE NOTICE 'PASS: Second reversal after reinstatement accepted.';


    -- =====================================================
    -- 14. VERIFY FINAL LEDGER AND CLAIM STATE
    -- =====================================================

    SELECT
        COUNT(*)
    INTO transaction_count
    FROM public.wallet_transactions
    WHERE reward_claim_id = test_claim_id;

    SELECT
        wallet_status,
        provider_status,
        funding_status
    INTO
        final_wallet_status,
        final_provider_status,
        final_funding_status
    FROM public.survey_reward_claims
    WHERE id = test_claim_id;


    IF transaction_count <> 4 THEN
        RAISE EXCEPTION
            'FAIL: Expected 4 wallet transactions, found %.',
            transaction_count;
    END IF;

    IF final_wallet_status <> 'reversed'
       OR final_provider_status <> 'reversed'
       OR final_funding_status <> 'confirmed' THEN

        RAISE EXCEPTION
            'FAIL: Unexpected final claim state: wallet %, provider %, funding %.',
            final_wallet_status,
            final_provider_status,
            final_funding_status;
    END IF;


    RAISE NOTICE 'PASS: Four valid ledger transactions recorded.';
    RAISE NOTICE 'PASS: Final claim state is correct.';
    RAISE NOTICE 'ALL WALLET LIFECYCLE TESTS PASSED.';

END;
$$;

ROLLBACK;