-- Paid access is per playlist. A login requirement in any membership applies to the song everywhere.
ALTER TABLE public."19_song_access"
  ADD COLUMN IF NOT EXISTS requires_login BOOLEAN NOT NULL DEFAULT false;

-- Audio is served through short-lived URLs issued after the server checks access.
UPDATE storage.buckets SET public = false WHERE id = 'songs';
DROP POLICY IF EXISTS "Allow public read on songs" ON storage.objects;
