BEGIN;

CREATE TABLE IF NOT EXISTS public."19_song_requests" (
  id uuid PRIMARY KEY,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  author text NOT NULL CHECK (char_length(btrim(author)) BETWEEN 1 AND 200),
  audio_url text CHECK (char_length(audio_url) <= 2048 AND audio_url LIKE 'https://%'),
  audio_path text NOT NULL UNIQUE,
  cover_path text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'discarded', 'pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  draft_expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour'),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  published_song_id bigint REFERENCES public."19_songs"(id) ON DELETE SET NULL,
  published_upload_id uuid,
  published_at timestamptz,
  media_deleted_at timestamptz,
  cleanup_attempted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS song_requests_one_draft ON public."19_song_requests" (user_id) WHERE status = 'draft';
CREATE INDEX IF NOT EXISTS song_requests_queue ON public."19_song_requests" (status, submitted_at, id) WHERE submitted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS song_requests_media_cleanup ON public."19_song_requests" (cleanup_attempted_at, created_at) WHERE media_deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public."19_song_request_quotas" (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  month_start date NOT NULL,
  used smallint NOT NULL DEFAULT 0 CHECK (used BETWEEN 0 AND 5),
  last_reset_at timestamptz,
  last_reset_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, month_start)
);

ALTER TABLE public."19_song_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."19_song_request_quotas" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."19_song_requests", public."19_song_request_quotas" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public."19_song_requests", public."19_song_request_quotas" TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('song-request-audio', 'song-request-audio', false, 52428800, ARRAY['audio/mpeg', 'audio/mp4']),
  ('song-request-covers', 'song-request-covers', false, 5000000, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.can_upload_song_request_asset(p_bucket text, p_path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true' AND EXISTS (
    SELECT 1 FROM public."19_song_requests" request
    WHERE request.user_id = auth.uid() AND request.status = 'draft' AND request.draft_expires_at > statement_timestamp()
      AND ((p_bucket = 'song-request-audio' AND request.audio_path = p_path)
        OR (p_bucket = 'song-request-covers' AND request.cover_path = p_path))
  );
$$;

REVOKE ALL ON FUNCTION public.can_upload_song_request_asset(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_upload_song_request_asset(text, text) TO anon, authenticated;

DROP POLICY IF EXISTS song_request_buckets_private ON storage.buckets;
CREATE POLICY song_request_buckets_private ON storage.buckets AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (id NOT IN ('song-request-audio', 'song-request-covers'));

DROP POLICY IF EXISTS song_request_objects_private ON storage.objects;
CREATE POLICY song_request_objects_private ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (bucket_id NOT IN ('song-request-audio', 'song-request-covers'));

DROP POLICY IF EXISTS song_request_objects_insert_guard ON storage.objects;
CREATE POLICY song_request_objects_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id NOT IN ('song-request-audio', 'song-request-covers') OR public.can_upload_song_request_asset(bucket_id, name));

DROP POLICY IF EXISTS song_request_objects_insert ON storage.objects;
CREATE POLICY song_request_objects_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('song-request-audio', 'song-request-covers'));

DROP POLICY IF EXISTS song_request_objects_update_guard ON storage.objects;
CREATE POLICY song_request_objects_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id NOT IN ('song-request-audio', 'song-request-covers'));

DROP POLICY IF EXISTS song_request_objects_delete_guard ON storage.objects;
CREATE POLICY song_request_objects_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id NOT IN ('song-request-audio', 'song-request-covers'));

-- Storage checks INSERT policies before streaming, then completes the upload with an elevated role.
-- Lock the draft during that last write so a discarded or expired upload cannot outlive cleanup.
CREATE OR REPLACE FUNCTION public.guard_song_request_asset_completion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM public."19_song_requests" request
  WHERE request.status = 'draft' AND request.user_id IS NOT NULL AND request.draft_expires_at > clock_timestamp()
    AND ((NEW.bucket_id = 'song-request-audio' AND request.audio_path = NEW.name)
      OR (NEW.bucket_id = 'song-request-covers' AND request.cover_path = NEW.name))
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE insufficient_privilege USING MESSAGE = 'This song request upload draft is closed.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_song_request_asset_completion() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_song_request_asset_completion ON storage.objects;
CREATE TRIGGER guard_song_request_asset_completion BEFORE INSERT OR UPDATE ON storage.objects
  FOR EACH ROW WHEN (NEW.bucket_id IN ('song-request-audio', 'song-request-covers'))
  EXECUTE FUNCTION public.guard_song_request_asset_completion();

CREATE OR REPLACE FUNCTION public.song_request_month(p_at timestamptz)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT date_trunc('month', p_at AT TIME ZONE 'UTC')::date;
$$;

CREATE OR REPLACE FUNCTION public.get_song_request_quotas(p_user_ids uuid[])
RETURNS TABLE (user_id uuid, remaining integer, resets_at timestamptz, last_reset_at timestamptz)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT account, 5 - coalesce(quota.used, 0), (calendar.month_start + interval '1 month') AT TIME ZONE 'UTC', quota.last_reset_at
  FROM unnest(p_user_ids) AS accounts(account)
  CROSS JOIN public.song_request_month(statement_timestamp()) AS calendar(month_start)
  LEFT JOIN public."19_song_request_quotas" quota ON quota.user_id = account AND quota.month_start = calendar.month_start;
$$;

CREATE OR REPLACE FUNCTION public.song_request_asset_present(p_bucket text, p_path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM storage.objects object WHERE object.bucket_id = p_bucket AND object.name = p_path
      AND (CASE WHEN jsonb_typeof(object.metadata->'size') = 'number' THEN
        (object.metadata->>'size')::numeric BETWEEN 1 AND
          CASE p_bucket WHEN 'song-request-audio' THEN 52428800 ELSE 5000000 END
        ELSE false END)
      AND object.metadata->>'mimetype' = CASE lower(substr(p_path, strpos(p_path, '.') + 1))
        WHEN 'mp3' THEN 'audio/mpeg' WHEN 'm4a' THEN 'audio/mp4' WHEN 'jpg' THEN 'image/jpeg'
        WHEN 'jpeg' THEN 'image/jpeg' WHEN 'png' THEN 'image/png' WHEN 'webp' THEN 'image/webp' WHEN 'avif' THEN 'image/avif' END
  );
$$;

CREATE OR REPLACE FUNCTION public.get_song_request_draft(p_user_id uuid)
RETURNS TABLE (id uuid, title text, author text, audio_url text, audio_path text, cover_path text, audio_uploaded boolean, cover_uploaded boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT request.id, request.title, request.author, request.audio_url, request.audio_path, request.cover_path,
    public.song_request_asset_present('song-request-audio', request.audio_path),
    public.song_request_asset_present('song-request-covers', request.cover_path)
  FROM public."19_song_requests" request
  WHERE request.user_id = p_user_id AND request.status = 'draft' AND request.draft_expires_at > statement_timestamp();
$$;

CREATE OR REPLACE FUNCTION public.begin_song_request(
  p_user_id uuid, p_id uuid, p_title text, p_author text, p_audio_url text, p_audio_extension text, p_cover_extension text
)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  existing public."19_song_requests"%ROWTYPE;
  draft_root text := p_user_id::text || '/' || p_id::text || '/';
  started_at timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1905));
  started_at := clock_timestamp();
  UPDATE public."19_song_requests" SET status = 'discarded'
  WHERE user_id = p_user_id AND status = 'draft' AND draft_expires_at <= started_at;

  SELECT * INTO existing FROM public."19_song_requests" WHERE id = p_id AND user_id = p_user_id;
  IF FOUND THEN
    IF existing.submitted_at IS NOT NULL THEN RETURN 'submitted'; END IF;
    IF existing.status = 'draft' THEN RETURN 'draft'; END IF;
    RETURN 'expired';
  END IF;

  IF EXISTS (SELECT 1 FROM public."19_song_requests" WHERE user_id = p_user_id AND status = 'draft') THEN
    RETURN 'draft_exists';
  END IF;
  IF EXISTS (SELECT 1 FROM public."19_song_request_quotas" WHERE user_id = p_user_id AND month_start = public.song_request_month(started_at) AND used >= 5) THEN
    RETURN 'limit';
  END IF;
  IF p_audio_extension NOT IN ('mp3', 'm4a') OR p_cover_extension NOT IN ('jpg', 'jpeg', 'png', 'webp', 'avif') THEN
    RAISE invalid_parameter_value USING MESSAGE = 'Select compatible audio and cover files.';
  END IF;

  INSERT INTO public."19_song_requests" (id, user_id, title, author, audio_url, audio_path, cover_path, draft_expires_at)
  VALUES (p_id, p_user_id, p_title, p_author, p_audio_url, draft_root || 'audio.' || p_audio_extension,
    draft_root || 'cover.' || p_cover_extension, started_at + interval '1 hour');
  RETURN 'draft';
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_song_request(p_user_id uuid, p_id uuid)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  draft public."19_song_requests"%ROWTYPE;
  completed_at timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1905));
  SELECT * INTO draft FROM public."19_song_requests" WHERE id = p_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF draft.submitted_at IS NOT NULL THEN RETURN 'submitted'; END IF;
  completed_at := clock_timestamp();
  IF draft.status <> 'draft' OR draft.draft_expires_at <= completed_at THEN RETURN 'expired'; END IF;
  IF NOT public.song_request_asset_present('song-request-audio', draft.audio_path)
    OR NOT public.song_request_asset_present('song-request-covers', draft.cover_path) THEN
    RETURN 'missing_media';
  END IF;

  INSERT INTO public."19_song_request_quotas" AS quota (user_id, month_start, used)
  VALUES (p_user_id, public.song_request_month(completed_at), 1)
  ON CONFLICT (user_id, month_start) DO UPDATE SET used = quota.used + 1 WHERE quota.used < 5;
  IF NOT FOUND THEN RETURN 'limit'; END IF;

  UPDATE public."19_song_requests" SET status = 'pending', submitted_at = completed_at WHERE id = p_id;
  RETURN 'submitted';
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_song_request_quota(p_user_id uuid, p_admin_id uuid, p_resets_at timestamptz, p_last_reset_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  reset_at timestamptz;
  current_month date;
  previous_reset timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1905));
  reset_at := clock_timestamp();
  current_month := public.song_request_month(reset_at);
  SELECT last_reset_at INTO previous_reset FROM public."19_song_request_quotas" WHERE user_id = p_user_id AND month_start = current_month;
  IF p_resets_at IS DISTINCT FROM ((current_month + interval '1 month') AT TIME ZONE 'UTC')
    OR previous_reset IS DISTINCT FROM p_last_reset_at THEN RETURN false; END IF;

  INSERT INTO public."19_song_request_quotas" (user_id, month_start, used, last_reset_at, last_reset_by)
  VALUES (p_user_id, current_month, 0, reset_at, p_admin_id)
  ON CONFLICT (user_id, month_start) DO UPDATE SET used = 0, last_reset_at = excluded.last_reset_at, last_reset_by = excluded.last_reset_by;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_song_request_cleanup(p_id uuid DEFAULT NULL)
RETURNS TABLE (id uuid, audio_path text, cover_path text) LANGUAGE sql SET search_path = pg_catalog AS $$
  WITH ready AS (
    SELECT request.id FROM public."19_song_requests" request
    WHERE (p_id IS NULL OR request.id = p_id) AND request.media_deleted_at IS NULL
      AND (request.cleanup_attempted_at IS NULL OR request.cleanup_attempted_at <= statement_timestamp() - interval '30 seconds')
      AND (request.status IN ('discarded', 'rejected') OR request.published_at IS NOT NULL
        OR (request.status = 'draft' AND request.draft_expires_at <= statement_timestamp()))
    ORDER BY request.cleanup_attempted_at NULLS FIRST, request.created_at
    LIMIT 6 FOR UPDATE SKIP LOCKED
  )
  UPDATE public."19_song_requests" request SET cleanup_attempted_at = statement_timestamp()
  FROM ready WHERE request.id = ready.id
  RETURNING request.id, request.audio_path, request.cover_path;
$$;

-- Stage bytes through Storage first. Commit the catalog entry, playlist access, and review linkage together.
CREATE OR REPLACE FUNCTION public.publish_requested_song(
  p_id uuid, p_admin_id uuid, p_playlist_id uuid, p_upload_id uuid,
  p_title text, p_author text, p_song_path text, p_image_path text, p_size_bytes bigint, p_tags text[],
  p_is_paid boolean, p_requires_login boolean, p_replace_song_id bigint, p_previous_song_path text
)
RETURNS TABLE (catalog_song_id bigint, used_uploaded_files boolean) LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  suggestion public."19_song_requests"%ROWTYPE;
  target_id bigint;
BEGIN
  SELECT * INTO suggestion FROM public."19_song_requests" WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR suggestion.status <> 'approved' THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE = 'Approve this song request before adding it to the catalog.';
  END IF;
  IF suggestion.published_at IS NOT NULL THEN
    IF suggestion.published_song_id IS NULL THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = 'The song added from this request was removed from the catalog.';
    END IF;
    RETURN QUERY SELECT suggestion.published_song_id, suggestion.published_upload_id = p_upload_id;
    RETURN;
  END IF;

  PERFORM 1 FROM public."19_playlists" WHERE id = p_playlist_id AND user_id = p_admin_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE SQLSTATE 'PT404' USING MESSAGE = 'Playlist not found.'; END IF;

  IF p_replace_song_id IS NULL THEN
    INSERT INTO public."19_songs" (user_id, title, author, song_path, image_path, size_bytes, tags)
    VALUES (p_admin_id, p_title, p_author, p_song_path, p_image_path, p_size_bytes, p_tags)
    RETURNING id INTO target_id;
  ELSE
    SELECT id INTO target_id FROM public."19_songs" WHERE id = p_replace_song_id AND user_id = p_admin_id
      AND song_path IS NOT DISTINCT FROM p_previous_song_path FOR UPDATE;
    IF NOT FOUND THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = 'The existing song changed during this upload. Review it, then choose Replace again.';
    END IF;
  END IF;

  INSERT INTO public."19_playlist_songs" (playlist_id, song_id, position)
  SELECT p_playlist_id, target_id, coalesce(max(position), -1) + 1 FROM public."19_playlist_songs" WHERE playlist_id = p_playlist_id
  ON CONFLICT (playlist_id, song_id) DO NOTHING;

  INSERT INTO public."19_song_access" (playlist_id, song_id, is_paid, requires_login)
  VALUES (p_playlist_id, target_id, p_is_paid, p_requires_login)
  ON CONFLICT (playlist_id, song_id) DO UPDATE SET is_paid = excluded.is_paid, requires_login = excluded.requires_login;

  -- Older deployments can still apply playlist tags when the membership is inserted.
  UPDATE public."19_songs" SET title = p_title, author = p_author, song_path = p_song_path,
    image_path = p_image_path, size_bytes = p_size_bytes, tags = p_tags WHERE id = target_id;
  UPDATE public."19_song_requests" SET published_song_id = target_id, published_upload_id = p_upload_id,
    published_at = clock_timestamp() WHERE id = p_id;
  RETURN QUERY SELECT target_id, true;
END;
$$;

REVOKE ALL ON FUNCTION public.song_request_month(timestamptz), public.get_song_request_quotas(uuid[]),
  public.song_request_asset_present(text, text), public.get_song_request_draft(uuid),
  public.begin_song_request(uuid, uuid, text, text, text, text, text), public.submit_song_request(uuid, uuid),
  public.reset_song_request_quota(uuid, uuid, timestamptz, timestamptz), public.claim_song_request_cleanup(uuid),
  public.publish_requested_song(uuid, uuid, uuid, uuid, text, text, text, text, bigint, text[], boolean, boolean, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.song_request_month(timestamptz), public.get_song_request_quotas(uuid[]),
  public.song_request_asset_present(text, text), public.get_song_request_draft(uuid),
  public.begin_song_request(uuid, uuid, text, text, text, text, text), public.submit_song_request(uuid, uuid),
  public.reset_song_request_quota(uuid, uuid, timestamptz, timestamptz), public.claim_song_request_cleanup(uuid),
  public.publish_requested_song(uuid, uuid, uuid, uuid, text, text, text, text, bigint, text[], boolean, boolean, bigint, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
