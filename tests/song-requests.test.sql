-- Run with pg_virtualenv psql -f tests/song-requests.test.sql.
\set ON_ERROR_STOP on

CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated, service_role;

CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (bucket_id text REFERENCES storage.buckets(id), name text, metadata jsonb, PRIMARY KEY (bucket_id, name));
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY old_bucket_policy ON storage.buckets USING (true) WITH CHECK (true);
CREATE POLICY old_object_policy ON storage.objects USING (true) WITH CHECK (true);

CREATE TABLE public."19_songs" (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL,
  title text, author text, song_path text, image_path text, tags text[], size_bytes bigint
);
CREATE TABLE public."19_playlists" (id uuid PRIMARY KEY, user_id uuid NOT NULL);
CREATE TABLE public."19_playlist_songs" (
  playlist_id uuid REFERENCES public."19_playlists"(id), song_id bigint REFERENCES public."19_songs"(id),
  position integer NOT NULL, PRIMARY KEY (playlist_id, song_id)
);
CREATE TABLE public."19_song_access" (
  playlist_id uuid, song_id bigint, is_paid boolean NOT NULL, requires_login boolean NOT NULL,
  PRIMARY KEY (playlist_id, song_id), FOREIGN KEY (playlist_id, song_id) REFERENCES public."19_playlist_songs"(playlist_id, song_id)
);
GRANT ALL ON ALL TABLES IN SCHEMA public, storage TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon, authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role;

INSERT INTO auth.users VALUES
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000003');
INSERT INTO public."19_playlists" VALUES ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003');

\ir ../supabase/migrations/20261129210200_song_requests.sql

SET ROLE service_role;
SELECT public.begin_song_request('00000000-0000-0000-0000-000000000001', '01000000-0000-0000-0000-000000000001',
  'Test audio', 'Listener', NULL, 'm4a', 'png');

SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002"}', false);
DO $$
BEGIN
  IF has_table_privilege('public."19_song_requests"', 'SELECT') OR has_function_privilege('public.reset_song_request_quota(uuid,uuid,timestamptz,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Listener has direct access to requests or quota reset';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id LIKE 'song-request-%') THEN RAISE EXCEPTION 'Listener can see private buckets'; END IF;
  BEGIN
    INSERT INTO storage.objects VALUES ('song-request-audio',
      '00000000-0000-0000-0000-000000000001/01000000-0000-0000-0000-000000000001/audio.m4a', '{}');
    RAISE EXCEPTION 'Listener can upload to a different account draft';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","is_anonymous":true}', false);
DO $$
BEGIN
  IF public.can_upload_song_request_asset('song-request-audio', '00000000-0000-0000-0000-000000000001/01000000-0000-0000-0000-000000000001/audio.m4a') THEN
    RAISE EXCEPTION 'Anonymous account can upload';
  END IF;
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001"}', false);
INSERT INTO storage.objects VALUES ('song-request-audio',
  '00000000-0000-0000-0000-000000000001/01000000-0000-0000-0000-000000000001/audio.m4a', '{"size":100,"mimetype":"audio/mp4"}');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.objects) THEN RAISE EXCEPTION 'Listener can view private objects'; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'song-request-audio';
  IF FOUND THEN RAISE EXCEPTION 'Listener can delete private objects'; END IF;
END;
$$;

SET ROLE service_role;
DO $$
DECLARE
  listener constant uuid := '00000000-0000-0000-0000-000000000001';
  other_user constant uuid := '00000000-0000-0000-0000-000000000002';
  reviewer constant uuid := '00000000-0000-0000-0000-000000000003';
  playlist constant uuid := '10000000-0000-0000-0000-000000000003';
  discarded constant uuid := '01000000-0000-0000-0000-000000000001';
  req_id uuid;
  reset_date timestamptz;
  created record;
  retried record;
BEGIN
  IF public.submit_song_request(listener, discarded) <> 'missing_media' THEN RAISE EXCEPTION 'Draft accepted with audio only'; END IF;
  UPDATE public."19_song_requests" SET status = 'discarded' WHERE id = discarded;
  BEGIN
    INSERT INTO storage.objects VALUES ('song-request-covers', listener || '/' || discarded || '/cover.png', '{"size":100,"mimetype":"image/png"}');
    RAISE EXCEPTION 'A late upload survived closing the draft';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  FOR index IN 1..5 LOOP
    req_id := md5('request ' || index)::uuid;
    IF public.begin_song_request(listener, req_id, 'Title', 'Artist', NULL, 'mp3', 'png') <> 'draft' THEN RAISE EXCEPTION 'Draft refused at %', index; END IF;
    IF public.begin_song_request(listener, gen_random_uuid(), 'Title', 'Artist', NULL, 'mp3', 'png') <> 'draft_exists' THEN RAISE EXCEPTION 'Second draft was started'; END IF;
    INSERT INTO storage.objects VALUES
      ('song-request-audio', listener || '/' || req_id || '/audio.mp3', '{"size":100,"mimetype":"audio/mpeg"}'),
      ('song-request-covers', listener || '/' || req_id || '/cover.png', '{"size":5000001,"mimetype":"image/png"}');
    IF public.submit_song_request(listener, req_id) <> 'missing_media' THEN RAISE EXCEPTION 'Oversize cover was accepted'; END IF;
    UPDATE storage.objects SET metadata = '{"size":5000000,"mimetype":"image/png"}' WHERE name = listener || '/' || req_id || '/cover.png';
    IF public.submit_song_request(listener, req_id) <> 'submitted' OR public.submit_song_request(listener, req_id) <> 'submitted' THEN RAISE EXCEPTION 'Submit retry failed'; END IF;
    IF index < 3 THEN UPDATE public."19_song_requests" SET status = 'approved', reviewed_by = reviewer WHERE id = req_id; END IF;
    IF index = 3 THEN UPDATE public."19_song_requests" SET status = 'rejected', reviewed_by = reviewer WHERE id = req_id; END IF;
    IF (SELECT remaining FROM public.get_song_request_quotas(ARRAY[listener])) <> 5 - index THEN RAISE EXCEPTION 'Wrong allowance after submission %', index; END IF;
  END LOOP;

  IF public.begin_song_request(listener, gen_random_uuid(), 'Title', 'Artist', NULL, 'mp3', 'png') <> 'limit' THEN RAISE EXCEPTION 'Sixth draft was allowed'; END IF;
  SELECT resets_at INTO reset_date FROM public.get_song_request_quotas(ARRAY[listener]);
  INSERT INTO public."19_song_request_quotas" (user_id, month_start, used) VALUES
    (other_user, public.song_request_month(now() - interval '45 days'), 5),
    (other_user, public.song_request_month(now()), 2);
  IF NOT public.reset_song_request_quota(listener, reviewer, reset_date, NULL) THEN RAISE EXCEPTION 'Reset failed'; END IF;
  IF public.reset_song_request_quota(listener, reviewer, reset_date, NULL) THEN RAISE EXCEPTION 'Retried reset ran twice'; END IF;
  IF (SELECT remaining FROM public.get_song_request_quotas(ARRAY[listener])) <> 5
    OR (SELECT remaining FROM public.get_song_request_quotas(ARRAY[other_user])) <> 3
    OR (SELECT count(*) FROM public."19_song_requests" WHERE submitted_at IS NOT NULL) <> 5 THEN
    RAISE EXCEPTION 'Reset affected another account or request history';
  END IF;

  PERFORM set_config('TimeZone', 'Europe/Berlin', true);
  IF public.song_request_month('2026-11-30 23:59:59+00') <> '2026-11-01'
    OR public.song_request_month('2026-12-01 00:00:00+00') <> '2026-12-01' THEN RAISE EXCEPTION 'Month does not roll over at midnight UTC'; END IF;
  IF public.reset_song_request_quota(other_user, reviewer, reset_date - interval '1 month', NULL) THEN RAISE EXCEPTION 'Stale reset crossed months'; END IF;

  req_id := md5('request 1')::uuid;
  BEGIN
    PERFORM public.publish_requested_song(req_id, reviewer, playlist, gen_random_uuid(), 'Title', 'Artist',
      'catalog/audio.mp3', 'catalog/cover.png', 100, ARRAY['first'], true, NULL, NULL, NULL);
    RAISE EXCEPTION 'Expected playlist access failure';
  EXCEPTION WHEN not_null_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM public."19_songs") OR EXISTS (SELECT 1 FROM public."19_song_requests" WHERE published_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Failed catalog write left partial data';
  END IF;

  SELECT * INTO created FROM public.publish_requested_song(req_id, reviewer, playlist, gen_random_uuid(), 'Title', 'Artist',
    'catalog/audio.mp3', 'catalog/cover.png', 100, ARRAY['first'], false, true, NULL, NULL);
  SELECT * INTO retried FROM public.publish_requested_song(req_id, reviewer, playlist, gen_random_uuid(), 'Duplicate', 'Artist',
    'catalog/duplicate.mp3', 'catalog/duplicate.png', 100, ARRAY['second'], false, false, NULL, NULL);
  IF NOT created.used_uploaded_files OR retried.used_uploaded_files OR created.catalog_song_id <> retried.catalog_song_id THEN
    RAISE EXCEPTION 'A second publication created another song';
  END IF;

  req_id := md5('request 2')::uuid;
  SELECT * INTO retried FROM public.publish_requested_song(req_id, reviewer, playlist, gen_random_uuid(), 'Replacement', 'Artist',
    'catalog/replacement.mp3', 'catalog/replacement.png', 100, ARRAY['second'], true, false, created.catalog_song_id, 'catalog/audio.mp3');
  IF retried.catalog_song_id <> created.catalog_song_id OR (SELECT count(*) FROM public."19_songs") <> 1
    OR NOT EXISTS (SELECT 1 FROM public."19_song_access" WHERE song_id = created.catalog_song_id AND is_paid AND NOT requires_login) THEN
    RAISE EXCEPTION 'Seeded replacement changed song identity or access';
  END IF;

  IF (SELECT count(*) FROM public.claim_song_request_cleanup()) <> 4 THEN
    RAISE EXCEPTION 'Cleanup must select only discarded, rejected, and published requests';
  END IF;
END;
$$;

RESET ROLE;
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-000000000004');

CREATE FUNCTION pg_temp.submit_fixture_request(account uuid, request_name text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  req_id uuid := md5(request_name)::uuid;
  prefix text := account || '/' || req_id || '/';
BEGIN
  IF public.begin_song_request(account, req_id, request_name, 'Artist', NULL, 'mp3', 'png') <> 'draft' THEN
    RAISE EXCEPTION 'Could not start fixture request %', request_name;
  END IF;
  INSERT INTO storage.objects VALUES
    ('song-request-audio', prefix || 'audio.mp3', '{"size":100,"mimetype":"audio/mpeg"}'),
    ('song-request-covers', prefix || 'cover.png', '{"size":100,"mimetype":"image/png"}');
  IF public.submit_song_request(account, req_id) <> 'submitted' THEN RAISE EXCEPTION 'Could not submit %', request_name; END IF;
END;
$$;

SELECT pg_temp.submit_fixture_request('00000000-0000-0000-0000-000000000004', request_name)
FROM unnest(ARRAY['legacy approved', 'review approval', 'review rejection']) request_name;
UPDATE public."19_song_requests" SET status = 'approved' WHERE id = md5('legacy approved')::uuid;
INSERT INTO public."19_song_requests" (id, user_id, title, author, status, audio_path, cover_path, submitted_at)
VALUES (md5('previous month')::uuid, '00000000-0000-0000-0000-000000000004', 'Previous month', 'Artist', 'pending',
  'previous/audio.mp3', 'previous/cover.png', (public.song_request_month(now()) - interval '1 day') AT TIME ZONE 'UTC');
INSERT INTO public."19_song_request_quotas" (user_id, month_start, used)
VALUES ('00000000-0000-0000-0000-000000000004', public.song_request_month((public.song_request_month(now()) - interval '1 day') AT TIME ZONE 'UTC'), 1);

\ir ../supabase/migrations/20261129220000_song_request_approval_quota.sql
\ir ../supabase/migrations/20261129220000_song_request_approval_quota.sql

SET ROLE authenticated;
DO $$
BEGIN
  IF has_function_privilege('public.review_song_request(uuid,uuid,boolean)', 'EXECUTE') OR
    has_function_privilege('public.reset_song_request_allowance(uuid,uuid,timestamptz,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Listener can bypass the admin review and reset routes';
  END IF;
END;
$$;

SET ROLE service_role;
DO $$
DECLARE
  listener constant uuid := '00000000-0000-0000-0000-000000000004';
  reviewer constant uuid := '00000000-0000-0000-0000-000000000003';
  approval constant uuid := md5('review approval')::uuid;
  rejection constant uuid := md5('review rejection')::uuid;
  quota record;
BEGIN
  SELECT * INTO quota FROM public.get_song_request_quotas(ARRAY[listener]);
  IF quota.remaining <> 3 THEN RAISE EXCEPTION 'Migration did not return a slot for the existing approval'; END IF;
  IF (SELECT remaining FROM public.review_song_request(approval, reviewer, true)) <> 4 THEN
    RAISE EXCEPTION 'Approval did not return one slot';
  END IF;
  IF (SELECT remaining FROM public.review_song_request(approval, reviewer, true)) <> 4 THEN
    RAISE EXCEPTION 'Retried approval returned a second slot';
  END IF;
  IF (SELECT remaining FROM public.review_song_request(rejection, reviewer, false)) <> 4 THEN
    RAISE EXCEPTION 'Rejection changed the allowance';
  END IF;
  IF (SELECT remaining FROM public.review_song_request(md5('previous month')::uuid, reviewer, true)) <> 4 THEN
    RAISE EXCEPTION 'Approval from a previous month changed the current allowance';
  END IF;

  PERFORM pg_temp.submit_fixture_request(listener, 'before reset');
  SELECT * INTO quota FROM public.reset_song_request_allowance(approval, reviewer, quota.resets_at, quota.last_reset_at);
  IF quota.remaining <> 5 OR quota.last_reset_at IS NULL THEN RAISE EXCEPTION 'Reset did not return the new allowance'; END IF;
  PERFORM pg_temp.submit_fixture_request(listener, 'after reset');
  IF (SELECT remaining FROM public.review_song_request(md5('before reset')::uuid, reviewer, true)) <> 4 THEN
    RAISE EXCEPTION 'Approval of a request from before reset returned a slot to the new allowance';
  END IF;
  UPDATE public."19_song_requests" SET status = 'approved' WHERE id = md5('after reset')::uuid;
  IF (SELECT remaining FROM public.get_song_request_quotas(ARRAY[listener])) <> 5 THEN
    RAISE EXCEPTION 'Approval through the original app endpoint did not reset usage';
  END IF;
END;
$$;
