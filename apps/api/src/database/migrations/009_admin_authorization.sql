-- =========================================================
-- 009: ADMINISTRATOR AUTHORIZATION
-- =========================================================

-- Current administrator role assignments.
CREATE TABLE public.user_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    role_name VARCHAR(30) NOT NULL
        CHECK (role_name IN ('admin')),

    granted_by UUID
        REFERENCES public.users(id) ON DELETE RESTRICT,

    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    revoked_by UUID
        REFERENCES public.users(id) ON DELETE RESTRICT,

    revoked_at TIMESTAMPTZ,

    grant_reason TEXT NOT NULL
        CHECK (LENGTH(BTRIM(grant_reason)) BETWEEN 5 AND 500),

    CHECK (
        (revoked_at IS NULL AND revoked_by IS NULL)
        OR
        (revoked_at IS NOT NULL AND revoked_by IS NOT NULL)
    )
);

CREATE UNIQUE INDEX user_roles_one_active_role
ON public.user_roles(user_id, role_name)
WHERE revoked_at IS NULL;

CREATE INDEX user_roles_user_lookup
ON public.user_roles(user_id, role_name)
WHERE revoked_at IS NULL;


-- Permanent administrator authorization audit history.
CREATE TABLE public.admin_role_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    target_user_id UUID NOT NULL
        REFERENCES public.users(id) ON DELETE RESTRICT,

    actor_user_id UUID
        REFERENCES public.users(id) ON DELETE RESTRICT,

    role_name VARCHAR(30) NOT NULL
        CHECK (role_name IN ('admin')),

    action VARCHAR(20) NOT NULL
        CHECK (action IN ('granted', 'revoked')),

    reason TEXT NOT NULL
        CHECK (LENGTH(BTRIM(reason)) BETWEEN 5 AND 500),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX admin_role_audit_target_idx
ON public.admin_role_audit(target_user_id, created_at DESC);

CREATE INDEX admin_role_audit_actor_idx
ON public.admin_role_audit(actor_user_id, created_at DESC);


-- Audit records cannot be modified or deleted.
CREATE OR REPLACE FUNCTION public.protect_admin_role_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Administrator audit records cannot be modified or deleted.';
END;
$$;

CREATE TRIGGER admin_role_audit_immutability
BEFORE UPDATE OR DELETE
ON public.admin_role_audit
FOR EACH ROW
EXECUTE FUNCTION public.protect_admin_role_audit();


-- =========================================================
-- END MIGRATION 009
-- =========================================================