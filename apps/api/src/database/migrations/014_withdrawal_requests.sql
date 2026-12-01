-- =========================================================
-- AVENZA MIGRATION 014
-- Withdrawal requests
--
-- Replaces the previous security_event-only approach.
-- Users submit a request; an administrator approves or
-- rejects it. Approval atomically inserts a
-- withdrawal_debit wallet transaction.
-- =========================================================


-- =========================================================
-- 1. WITHDRAWAL REQUESTS TABLE
-- =========================================================

CREATE TABLE public.withdrawal_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    -- Snapshot of the balance at request time (informational).
    requested_amount NUMERIC(18, 6) NOT NULL
        CHECK (requested_amount > 0),

    unit VARCHAR(50) NOT NULL
        CHECK (LENGTH(TRIM(unit)) > 0),

    -- 'pending' → 'approved' | 'rejected'
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),

    -- Payment method — M-Pesa is the only supported method.
    payment_method VARCHAR(50) NOT NULL DEFAULT 'mpesa'
        CHECK (payment_method IN ('mpesa')),

    -- Optional phone number supplied by the user at request time.
    phone_number VARCHAR(30),

    -- Admin who acted on this request.
    reviewed_by UUID
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    review_note TEXT,
    reviewed_at TIMESTAMPTZ,

    -- Link to the wallet debit created on approval.
    wallet_transaction_id UUID,

    -- Fee deducted (5 % platform fee).
    fee_amount NUMERIC(18, 6)
        CHECK (fee_amount IS NULL OR fee_amount >= 0),

    -- Net amount after fee.
    net_amount NUMERIC(18, 6)
        CHECK (net_amount IS NULL OR net_amount > 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Approval must have reviewer + timestamp + wallet link.
    CONSTRAINT withdrawal_approval_fields
        CHECK (
            status <> 'approved'
            OR (
                reviewed_by IS NOT NULL
                AND reviewed_at IS NOT NULL
                AND wallet_transaction_id IS NOT NULL
                AND fee_amount IS NOT NULL
                AND net_amount IS NOT NULL
            )
        ),

    -- Rejection must have reviewer + timestamp.
    CONSTRAINT withdrawal_rejection_fields
        CHECK (
            status <> 'rejected'
            OR (
                reviewed_by IS NOT NULL
                AND reviewed_at IS NOT NULL
            )
        )
);

CREATE INDEX withdrawal_requests_user_idx
ON public.withdrawal_requests(user_id, created_at DESC);

CREATE INDEX withdrawal_requests_status_idx
ON public.withdrawal_requests(status, created_at DESC);

-- Only one pending request per user at a time.
CREATE UNIQUE INDEX withdrawal_requests_one_pending_per_user
ON public.withdrawal_requests(user_id)
WHERE status = 'pending';


-- =========================================================
-- 2. BACK-REFERENCE FROM wallet_transactions
-- =========================================================

ALTER TABLE public.wallet_transactions
ADD COLUMN IF NOT EXISTS withdrawal_request_id UUID
    REFERENCES public.withdrawal_requests(id)
    ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS wallet_withdrawal_request_idx
ON public.wallet_transactions(withdrawal_request_id)
WHERE withdrawal_request_id IS NOT NULL;

-- withdrawal_debit must reference a withdrawal request.
ALTER TABLE public.wallet_transactions
ADD CONSTRAINT wallet_withdrawal_debit_requires_request
CHECK (
    transaction_type <> 'withdrawal_debit'
    OR withdrawal_request_id IS NOT NULL
);


-- =========================================================
-- 3. PROTECT WITHDRAWAL REQUESTS FROM UNSAFE MUTATIONS
-- =========================================================

CREATE OR REPLACE FUNCTION public.protect_withdrawal_request()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Once approved or rejected, the request is immutable.
    IF OLD.status IN ('approved', 'rejected') THEN
        RAISE EXCEPTION
            'Withdrawal request % is already % and cannot be modified.',
            OLD.id, OLD.status;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER withdrawal_request_protection
BEFORE UPDATE
ON public.withdrawal_requests
FOR EACH ROW
EXECUTE FUNCTION public.protect_withdrawal_request();


-- =========================================================
-- COMMENTS
-- =========================================================

COMMENT ON TABLE public.withdrawal_requests IS
'Tracks user withdrawal requests. Approval atomically creates a withdrawal_debit wallet transaction.';

COMMENT ON COLUMN public.withdrawal_requests.requested_amount IS
'Balance snapshot at request time. Actual debit uses the live balance at approval time.';

COMMENT ON COLUMN public.withdrawal_requests.fee_amount IS
'5% platform fee deducted from the gross amount on approval.';

COMMENT ON COLUMN public.withdrawal_requests.net_amount IS
'Amount paid out to the user after fee deduction.';

-- =========================================================
-- END OF MIGRATION 014
-- =========================================================
