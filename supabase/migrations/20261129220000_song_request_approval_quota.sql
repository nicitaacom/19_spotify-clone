BEGIN;

CREATE OR REPLACE FUNCTION public.return_approved_song_request_slot()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  UPDATE public."19_song_request_quotas" quota
  SET used = quota.used - 1
  WHERE quota.user_id = OLD.user_id
    AND quota.month_start = public.song_request_month(OLD.submitted_at)
    AND (quota.last_reset_at IS NULL OR OLD.submitted_at > quota.last_reset_at)
    AND quota.used > 0;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.return_approved_song_request_slot() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS return_approved_song_request_slot ON public."19_song_requests";
CREATE TRIGGER return_approved_song_request_slot AFTER UPDATE OF status ON public."19_song_requests"
  FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status = 'approved')
  EXECUTE FUNCTION public.return_approved_song_request_slot();

-- Reconcile approvals made before this migration. The reset comparison guards concurrent resets.
WITH usage AS (
  SELECT quota.user_id, quota.month_start, quota.last_reset_at, least(count(request.id), 5)::smallint AS used
  FROM public."19_song_request_quotas" quota
  LEFT JOIN public."19_song_requests" request ON request.user_id = quota.user_id
    AND request.status IN ('pending', 'rejected')
    AND request.submitted_at >= (quota.month_start::timestamp AT TIME ZONE 'UTC')
    AND request.submitted_at < ((quota.month_start + interval '1 month') AT TIME ZONE 'UTC')
    AND (quota.last_reset_at IS NULL OR request.submitted_at > quota.last_reset_at)
  GROUP BY quota.user_id, quota.month_start, quota.last_reset_at
)
UPDATE public."19_song_request_quotas" quota SET used = usage.used
FROM usage
WHERE quota.user_id = usage.user_id AND quota.month_start = usage.month_start
  AND quota.last_reset_at IS NOT DISTINCT FROM usage.last_reset_at AND quota.used <> usage.used;

CREATE OR REPLACE FUNCTION public.review_song_request(p_id uuid, p_reviewer uuid, p_approve boolean)
RETURNS TABLE (user_id uuid, remaining integer, resets_at timestamptz, last_reset_at timestamptz)
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  target_status text := CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
  existing_status text;
  submitter uuid;
BEGIN
  UPDATE public."19_song_requests" request
  SET status = target_status, reviewed_at = clock_timestamp(), reviewed_by = p_reviewer
  WHERE request.id = p_id AND request.status = 'pending'
  RETURNING request.user_id INTO submitter;

  IF NOT FOUND THEN
    SELECT request.status, request.user_id INTO existing_status, submitter
    FROM public."19_song_requests" request WHERE request.id = p_id AND request.submitted_at IS NOT NULL;
    IF NOT FOUND THEN RAISE SQLSTATE 'PT404' USING MESSAGE = 'Suggestion not found.'; END IF;
    IF existing_status <> target_status THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = 'This suggestion has already been reviewed.';
    END IF;
  END IF;

  RETURN QUERY SELECT quota.* FROM public.get_song_request_quotas(ARRAY[submitter]) quota;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_song_request_allowance(p_id uuid, p_admin_id uuid, p_resets_at timestamptz, p_last_reset_at timestamptz)
RETURNS TABLE (user_id uuid, remaining integer, resets_at timestamptz, last_reset_at timestamptz)
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  submitter uuid;
BEGIN
  SELECT request.user_id INTO submitter FROM public."19_song_requests" request
  WHERE request.id = p_id AND request.submitted_at IS NOT NULL;
  IF submitter IS NULL THEN RAISE SQLSTATE 'PT404' USING MESSAGE = 'Submitter not found.'; END IF;
  IF NOT public.reset_song_request_quota(submitter, p_admin_id, p_resets_at, p_last_reset_at) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE = 'The allowance changed. Check the refreshed queue before resetting again.';
  END IF;

  RETURN QUERY SELECT quota.* FROM public.get_song_request_quotas(ARRAY[submitter]) quota;
END;
$$;

REVOKE ALL ON FUNCTION public.review_song_request(uuid, uuid, boolean),
  public.reset_song_request_allowance(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_song_request(uuid, uuid, boolean),
  public.reset_song_request_allowance(uuid, uuid, timestamptz, timestamptz) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
