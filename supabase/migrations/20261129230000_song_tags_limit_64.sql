CREATE OR REPLACE FUNCTION public.valid_music_song_tags(song_tags TEXT[])
RETURNS BOOLEAN LANGUAGE SQL IMMUTABLE SET search_path = pg_catalog, public
AS $function$
    SELECT song_tags IS NOT NULL
       AND COALESCE(array_ndims(song_tags), 1) = 1
       AND COALESCE(array_lower(song_tags, 1), 1) = 1
       AND cardinality(song_tags) <= 64
       AND NOT EXISTS (
           SELECT 1 FROM unnest(song_tags) AS entry(tag)
           WHERE tag IS NULL OR char_length(tag) NOT BETWEEN 1 AND 32
              OR tag <> public.canonical_music_tag(tag)
              OR tag !~ '^[[:alnum:]][[:alnum:] _-]*$'
       )
       AND cardinality(song_tags) = (SELECT count(DISTINCT tag) FROM unnest(song_tags) AS entry(tag));
$function$;
