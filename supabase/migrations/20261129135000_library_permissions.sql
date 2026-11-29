BEGIN;

-- Older databases ran these catalog additions separately. Install them before any functions or indexes use them.
ALTER TABLE public."19_playlists"
  ADD COLUMN IF NOT EXISTS cover_image_path text;

ALTER TABLE public."19_songs"
  ADD COLUMN IF NOT EXISTS size_bytes bigint,
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT ARRAY[]::text[];

ALTER TABLE public."19_song_access"
  ADD COLUMN IF NOT EXISTS requires_login boolean NOT NULL DEFAULT false;

-- Older uploader playlists published tracks without an access row. Preserve those grants once.
-- A listener's playlist can keep a reference to a track without publishing it again.
DO $$
BEGIN
  IF to_regprocedure('public.resolve_song_access(bigint[],uuid,text[],uuid)') IS NULL THEN
    INSERT INTO public."19_song_access" (playlist_id, song_id, is_paid, requires_login)
    SELECT membership.playlist_id, membership.song_id, false, false
    FROM public."19_playlist_songs" membership
    JOIN public."19_playlists" playlist ON playlist.id = membership.playlist_id
    JOIN public."19_songs" song ON song.id = membership.song_id AND song.user_id = playlist.user_id
    ON CONFLICT (playlist_id, song_id) DO NOTHING;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS "19_song_access_song_id_idx" ON public."19_song_access" (song_id);

-- Grant audio from publisher access rows, a verified purchase, or ownership. A playlist reference
-- alone grants nothing. Use the same decision for playback, exports and direct metadata reads.
CREATE OR REPLACE FUNCTION public.resolve_song_access(
  p_song_ids bigint[], p_user_id uuid, p_admin_ids text[], p_playlist_id uuid
)
RETURNS TABLE (
  song_id bigint, is_paid boolean, requires_login boolean, login_restricted boolean,
  login_required boolean, can_play boolean, unlock_slug text
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH songs AS (
    SELECT id, user_id FROM public."19_songs" WHERE id = ANY(p_song_ids)
  ), grants AS (
    SELECT access.song_id, access.playlist_id, access.is_paid, access.requires_login,
      playlist.slug, playlist.created_at, playlist.user_id, playlist.visibility <> 'private' AS published,
      COALESCE(playlist.user_id = p_user_id, false) AS manages_playlist,
      EXISTS (
        SELECT 1 FROM public."19_playlist_orders" purchase
        WHERE purchase.playlist_id = playlist.id AND purchase.user_id = p_user_id AND purchase.status = 'paid'
      ) AS purchased
    FROM public."19_song_access" access
    JOIN songs ON songs.id = access.song_id
    JOIN public."19_playlists" playlist ON playlist.id = access.playlist_id
  ), summary AS (
    SELECT grants.song_id,
      bool_or(requires_login) AS login_for_song,
      bool_or(published OR manages_playlist) AS visible,
      bool_or(is_paid AND (published OR manages_playlist)) AS paid_for_song,
      bool_or(manages_playlist OR (published AND (NOT is_paid OR purchased))) AS playable,
      bool_or(playlist_id = p_playlist_id) AS local_grant,
      bool_or(playlist_id = p_playlist_id AND is_paid) AS local_paid,
      bool_or(playlist_id = p_playlist_id AND requires_login) AS local_login,
      bool_or(playlist_id = p_playlist_id AND (manages_playlist OR (published AND (NOT is_paid OR purchased)))) AS local_playable,
      (array_agg(slug ORDER BY created_at, playlist_id)
        FILTER (WHERE is_paid AND published AND user_id::text = ANY(p_admin_ids)))[1] AS unlock_slug
    FROM grants
    GROUP BY grants.song_id
  )
  SELECT songs.id,
    COALESCE(CASE WHEN summary.local_grant THEN summary.local_paid ELSE summary.paid_for_song END, false),
    COALESCE(CASE WHEN p_playlist_id IS NOT NULL THEN summary.local_login ELSE summary.login_for_song AND summary.visible END, false),
    COALESCE(summary.login_for_song AND summary.visible, false),
    COALESCE(summary.login_for_song AND summary.visible, false) AND p_user_id IS NULL,
    COALESCE(songs.user_id = p_user_id OR p_user_id::text = ANY(p_admin_ids), false)
      OR ((p_user_id IS NOT NULL OR NOT COALESCE(summary.login_for_song, false))
        AND COALESCE(CASE WHEN summary.local_grant THEN summary.local_playable ELSE summary.playable END, false)),
    summary.unlock_slug
  FROM songs
  LEFT JOIN summary ON summary.song_id = songs.id;
$$;

REVOKE ALL ON FUNCTION public.resolve_song_access(bigint[], uuid, text[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_song_access(bigint[], uuid, text[], uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.list_playable_song_files(p_user_id uuid, p_admin_ids text[], p_after bigint)
RETURNS TABLE (id bigint, title text, song_path text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT song.id, song.title, song.song_path
  FROM public."19_songs" song
  WHERE song.id > p_after AND NULLIF(song.song_path, '') IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.resolve_song_access(ARRAY[song.id], p_user_id, p_admin_ids, NULL) access WHERE access.can_play)
  ORDER BY song.id
  LIMIT 24;
$$;

REVOKE ALL ON FUNCTION public.list_playable_song_files(uuid, text[], bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_playable_song_files(uuid, text[], bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.can_read_song_metadata(p_song_id bigint)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT COALESCE((
    SELECT access.can_play
    FROM public.resolve_song_access(ARRAY[p_song_id],
      CASE WHEN auth.jwt()->>'is_anonymous' = 'true' THEN NULL ELSE auth.uid() END,
      ARRAY[]::text[], NULL) access
  ), false);
$$;

REVOKE ALL ON FUNCTION public.can_read_song_metadata(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_song_metadata(bigint) TO anon, authenticated;

-- Recommendations deliberately expose public/free tracks. Respect the same login restriction.
CREATE OR REPLACE FUNCTION public.public_music_catalog()
RETURNS TABLE(id bigint, title text, author text, image_path text, created_at timestamptz, tags text[], playlist_slug text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT song.id, song.title, song.author, song.image_path, song.created_at, song.tags, published.slug
  FROM public."19_songs" song
  JOIN LATERAL (
    SELECT playlist.slug FROM public."19_song_access" access
    JOIN public."19_playlists" playlist ON playlist.id = access.playlist_id
    WHERE access.song_id = song.id AND playlist.visibility = 'public'
      AND playlist.user_id = song.user_id AND NOT access.is_paid
    ORDER BY playlist.created_at DESC, playlist.id LIMIT 1
  ) published ON true
  WHERE NOT EXISTS (SELECT 1 FROM public."19_song_access" access WHERE access.song_id = song.id AND access.requires_login);
$$;

REVOKE ALL ON FUNCTION public.public_music_catalog() FROM PUBLIC, anon, authenticated;

ALTER TABLE public."19_songs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."19_playlists" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."19_playlist_songs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."19_song_access" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."19_playlist_commerce" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."19_playlist_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."19_customers" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public."19_songs", public."19_playlists", public."19_playlist_songs",
  public."19_song_access", public."19_playlist_commerce", public."19_playlist_orders", public."19_customers"
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public."19_songs", public."19_playlists", public."19_playlist_songs" TO anon, authenticated;
GRANT UPDATE (title, description, visibility, slug, updated_at), DELETE ON public."19_playlists" TO authenticated;
GRANT INSERT (playlist_id, song_id, position), UPDATE (position), DELETE ON public."19_playlist_songs" TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public."19_songs", public."19_playlists", public."19_playlist_songs",
  public."19_song_access", public."19_playlist_commerce", public."19_playlist_orders", public."19_customers" TO service_role;

DROP POLICY IF EXISTS "Library metadata guard" ON public."19_songs";
CREATE POLICY "Library metadata guard" ON public."19_songs" AS RESTRICTIVE
  FOR SELECT TO anon, authenticated USING (public.can_read_song_metadata(id));

DROP POLICY IF EXISTS "Library song read" ON public."19_songs";
CREATE POLICY "Library song read" ON public."19_songs"
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Library playlist visibility guard" ON public."19_playlists";
CREATE POLICY "Library playlist visibility guard" ON public."19_playlists" AS RESTRICTIVE
  FOR SELECT TO anon, authenticated USING (visibility <> 'private' OR user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Library playlist update guard" ON public."19_playlists";
CREATE POLICY "Library playlist update guard" ON public."19_playlists" AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Library playlist deletion guard" ON public."19_playlists";
CREATE POLICY "Library playlist deletion guard" ON public."19_playlists" AS RESTRICTIVE
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Library membership visibility guard" ON public."19_playlist_songs";
CREATE POLICY "Library membership visibility guard" ON public."19_playlist_songs" AS RESTRICTIVE
  FOR SELECT TO anon, authenticated USING (
    EXISTS (SELECT 1 FROM public."19_playlists" playlist WHERE playlist.id = playlist_id)
  );

DROP POLICY IF EXISTS "Library membership insert guard" ON public."19_playlist_songs";
CREATE POLICY "Library membership insert guard" ON public."19_playlist_songs" AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public."19_playlists" playlist WHERE playlist.id = playlist_id AND playlist.user_id = (SELECT auth.uid()))
    AND public.can_read_song_metadata(song_id)
  );

DROP POLICY IF EXISTS "Library membership update guard" ON public."19_playlist_songs";
CREATE POLICY "Library membership update guard" ON public."19_playlist_songs" AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public."19_playlists" playlist WHERE playlist.id = playlist_id AND playlist.user_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Library membership deletion guard" ON public."19_playlist_songs";
CREATE POLICY "Library membership deletion guard" ON public."19_playlist_songs" AS RESTRICTIVE
  FOR DELETE TO authenticated USING (
    EXISTS (SELECT 1 FROM public."19_playlists" playlist WHERE playlist.id = playlist_id AND playlist.user_id = (SELECT auth.uid()))
  );

-- Cover bytes remain public. Browser clients cannot enumerate library objects, change the
-- bucket's visibility, or write audio/covers directly. App routes authorize their writes.
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
UPDATE storage.buckets SET public = false WHERE id = 'songs';

DROP POLICY IF EXISTS "Library bucket insert guard" ON storage.buckets;
CREATE POLICY "Library bucket insert guard" ON storage.buckets AS RESTRICTIVE
  FOR INSERT TO anon, authenticated WITH CHECK (id NOT IN ('songs', 'images'));

DROP POLICY IF EXISTS "Library bucket update guard" ON storage.buckets;
CREATE POLICY "Library bucket update guard" ON storage.buckets AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated USING (id NOT IN ('songs', 'images'));

DROP POLICY IF EXISTS "Library bucket deletion guard" ON storage.buckets;
CREATE POLICY "Library bucket deletion guard" ON storage.buckets AS RESTRICTIVE
  FOR DELETE TO anon, authenticated USING (id NOT IN ('songs', 'images'));

DROP POLICY IF EXISTS "Library objects server only" ON storage.objects;
CREATE POLICY "Library objects server only" ON storage.objects AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (bucket_id NOT IN ('songs', 'images'));

-- Create the playlist and its commerce settings in one transaction.
CREATE OR REPLACE FUNCTION public.create_library_playlist(
  p_user_id uuid, p_slug text, p_title text, p_description text, p_visibility public.playlist_visibility,
  p_price_cents integer, p_youtube_url text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  new_id uuid;
BEGIN
  INSERT INTO public."19_playlists" (user_id, slug, title, description, visibility)
    VALUES (p_user_id, p_slug, p_title, p_description, p_visibility) RETURNING id INTO new_id;
  INSERT INTO public."19_playlist_commerce" (playlist_id, price_cents, youtube_url)
    VALUES (new_id, p_price_cents, p_youtube_url);
  RETURN new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_library_playlist(uuid, text, text, text, public.playlist_visibility, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_library_playlist(uuid, text, text, text, public.playlist_visibility, integer, text)
  TO service_role;

CREATE INDEX IF NOT EXISTS "19_songs_song_path_idx" ON public."19_songs" (song_path);
CREATE INDEX IF NOT EXISTS "19_songs_image_path_idx" ON public."19_songs" (image_path);
CREATE INDEX IF NOT EXISTS "19_playlists_cover_path_idx" ON public."19_playlists" (cover_image_path);

CREATE OR REPLACE FUNCTION public.library_storage_owners(p_bucket text, p_path text)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT user_id FROM public."19_songs" WHERE p_bucket = 'songs' AND song_path = p_path
  UNION
  SELECT user_id FROM public."19_songs" WHERE p_bucket = 'images' AND image_path = p_path
  UNION
  SELECT user_id FROM public."19_playlists" WHERE p_bucket = 'images' AND cover_image_path = p_path;
$$;

REVOKE ALL ON FUNCTION public.library_storage_owners(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.library_storage_owners(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.owned_backup_paths(p_user_id uuid, p_bucket text, p_paths text[])
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT path FROM unnest(p_paths) AS entries(path)
  WHERE ARRAY(SELECT public.library_storage_owners(p_bucket, path)) = ARRAY[p_user_id];
$$;

REVOKE ALL ON FUNCTION public.owned_backup_paths(uuid, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owned_backup_paths(uuid, text, text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.can_restore_library_path(p_user_id uuid, p_bucket text, p_path text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p_path IS NULL OR ARRAY(SELECT public.library_storage_owners(p_bucket, p_path)) = ARRAY[p_user_id]
    OR (NOT EXISTS (SELECT 1 FROM public.library_storage_owners(p_bucket, p_path))
      AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = p_bucket AND name = p_path));
$$;

REVOKE ALL ON FUNCTION public.can_restore_library_path(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- Check ownership and write within the same transaction, including collisions with concurrent imports.
-- Overlay fields present in older CSVs on the current row, preserving fields those archives lack.
CREATE OR REPLACE FUNCTION public.restore_library_owner_rows(p_user_id uuid, p_table text, p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  entry jsonb;
  restored integer := 0;
  previous_song public."19_songs";
  song public."19_songs";
  playlist public."19_playlists";
  song_id_sequence regclass;
BEGIN
  IF p_user_id IS NULL OR p_table IS NULL OR p_table NOT IN ('19_songs', '19_playlists', '19_song_access') THEN
    RAISE EXCEPTION 'Invalid backup owner or table';
  END IF;
  LOCK TABLE public."19_playlists", public."19_songs" IN SHARE ROW EXCLUSIVE MODE;

  IF p_table = '19_song_access' THEN
    -- A matching song ID can belong to someone else when restoring into a different catalog.
    INSERT INTO public."19_song_access" (playlist_id, song_id, is_paid, requires_login)
    SELECT incoming.playlist_id, incoming.song_id, incoming.is_paid,
      COALESCE(incoming.requires_login, current_access.requires_login, false)
    FROM jsonb_to_recordset(p_rows) AS incoming(playlist_id uuid, song_id bigint, is_paid boolean, requires_login boolean)
    JOIN public."19_playlists" parent ON parent.id = incoming.playlist_id AND parent.user_id = p_user_id
    JOIN public."19_songs" track ON track.id = incoming.song_id AND track.user_id = p_user_id
    JOIN public."19_playlist_songs" membership ON (membership.playlist_id, membership.song_id) = (incoming.playlist_id, incoming.song_id)
    LEFT JOIN public."19_song_access" current_access ON (current_access.playlist_id, current_access.song_id) = (incoming.playlist_id, incoming.song_id)
    ON CONFLICT (playlist_id, song_id) DO UPDATE SET is_paid = EXCLUDED.is_paid, requires_login = EXCLUDED.requires_login;
    GET DIAGNOSTICS restored = ROW_COUNT;
    RETURN restored;
  END IF;

  FOR entry IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    IF p_table = '19_songs' THEN
      SELECT * INTO previous_song FROM public."19_songs" WHERE id = (entry->>'id')::bigint;
      IF FOUND AND previous_song.user_id IS DISTINCT FROM p_user_id THEN CONTINUE; END IF;
      song := jsonb_populate_record(previous_song, entry);
      IF NOT public.can_restore_library_path(p_user_id, 'songs', song.song_path)
        OR NOT public.can_restore_library_path(p_user_id, 'images', song.image_path)
        OR (song.song_path IS DISTINCT FROM previous_song.song_path AND EXISTS (
          SELECT 1 FROM public."19_songs" other WHERE other.song_path = song.song_path AND other.id <> song.id
        )) THEN CONTINUE;
      END IF;

      INSERT INTO public."19_songs" (id, user_id, title, author, created_at, song_path, image_path, size_bytes, tags)
      VALUES (song.id, p_user_id, song.title, song.author, COALESCE(song.created_at, now()), song.song_path,
        song.image_path, song.size_bytes, COALESCE(song.tags, ARRAY[]::text[]))
      ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, author = EXCLUDED.author, created_at = EXCLUDED.created_at,
        song_path = EXCLUDED.song_path, image_path = EXCLUDED.image_path, size_bytes = EXCLUDED.size_bytes, tags = EXCLUDED.tags;
    ELSE
      SELECT * INTO playlist FROM public."19_playlists" WHERE id = (entry->>'id')::uuid;
      IF FOUND AND playlist.user_id IS DISTINCT FROM p_user_id THEN CONTINUE; END IF;
      playlist := jsonb_populate_record(playlist, entry);
      IF NOT public.can_restore_library_path(p_user_id, 'images', playlist.cover_image_path) THEN CONTINUE; END IF;
      IF playlist.visibility = 'private' AND EXISTS (
        SELECT 1 FROM public."19_playlist_orders" purchase
        WHERE purchase.playlist_id = playlist.id AND purchase.status IN ('pending', 'paid', 'suspended')
      ) THEN CONTINUE; END IF;

      INSERT INTO public."19_playlists" (id, user_id, slug, title, description, visibility, cover_image_path, created_at, updated_at)
      VALUES (playlist.id, p_user_id, playlist.slug, playlist.title, playlist.description, COALESCE(playlist.visibility, 'private'),
        playlist.cover_image_path, COALESCE(playlist.created_at, now()), COALESCE(playlist.updated_at, now()))
      ON CONFLICT (id) DO UPDATE SET slug = EXCLUDED.slug, title = EXCLUDED.title, description = EXCLUDED.description,
        visibility = EXCLUDED.visibility, cover_image_path = EXCLUDED.cover_image_path, created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at;
    END IF;
    restored := restored + 1;
  END LOOP;

  IF p_table = '19_songs' AND restored > 0 THEN
    song_id_sequence := pg_get_serial_sequence('public."19_songs"', 'id');
    IF song_id_sequence IS NOT NULL THEN
      PERFORM setval(song_id_sequence, GREATEST(pg_sequence_last_value(song_id_sequence), (SELECT MAX(id) FROM public."19_songs")));
    END IF;
  END IF;
  RETURN restored;
END;
$$;

REVOKE ALL ON FUNCTION public.restore_library_owner_rows(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_library_owner_rows(uuid, text, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
