BEGIN;

CREATE INDEX IF NOT EXISTS idx_expected_payments_waiting_business_id
    ON public.expected_payments (business_id, id)
    WHERE status = 'WAITING';

-- Evidence differs per expected payment; update it in the same CAS as the state.
CREATE OR REPLACE FUNCTION public.review_expected_payment_matches(
    p_business_id uuid,
    p_store_id uuid,
    p_transaction_id text,
    p_candidates jsonb
) RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
    UPDATE public.expected_payments AS expected
    SET status = 'MANUAL_REVIEW',
        match_score = (candidate.evidence ->> 'score')::integer,
        match_candidates = jsonb_build_array(candidate.evidence || jsonb_build_object('transaction_id', p_transaction_id))
    FROM jsonb_to_recordset(p_candidates) AS candidate(id uuid, evidence jsonb)
    WHERE expected.id = candidate.id
      AND expected.business_id = p_business_id
      AND (p_store_id IS NULL OR expected.store_id = p_store_id)
      AND expected.status = 'WAITING';
$function$;

REVOKE ALL ON FUNCTION public.review_expected_payment_matches(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_expected_payment_matches(uuid, uuid, text, jsonb) TO service_role;

COMMIT;
