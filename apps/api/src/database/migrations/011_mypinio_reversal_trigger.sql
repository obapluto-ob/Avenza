-- =========================================================
-- 011. ATTACH REVERSAL VALIDATION TO WALLET LEDGER
-- =========================================================

CREATE TRIGGER survey_wallet_reversal_validation
BEFORE INSERT ON public.wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION public.validate_survey_wallet_reversal();