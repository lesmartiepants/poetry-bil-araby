-- They Were Just People · كانوا بشراً مثلنا (editorial/collections/they-were-just-people.md).
-- Inserts the published collection card and its seven poems in reading order.
-- Runs through `supabase db query --linked -f`; the final statement is COMMIT (or ROLLBACK for a dry run).
BEGIN;

DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM public.collections WHERE slug = 'they-were-just-people') THEN
    RAISE EXCEPTION 'Collection they-were-just-people already exists';
  END IF;
  IF (SELECT count(*) FROM public.poems WHERE id = ANY(ARRAY[75173,45678,86612,80768,89758,63123,57434])) <> 7 THEN
    RAISE EXCEPTION 'A collection poem is missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.poems
    WHERE id = ANY(ARRAY[75173,45678,86612,80768,89758,63123,57434])
      AND array_length(string_to_array(content, '*'), 1)
          IS DISTINCT FROM array_length(string_to_array(coalesce(cached_translation, ''), '*'), 1)
  ) THEN
    RAISE EXCEPTION 'A collection poem has misaligned Arabic and English';
  END IF;
END $g$;

INSERT INTO public.collections
  (slug, kind, title_en, title_ar, subtitle_en, subtitle_ar, intro, step_label_en, step_label_ar, colour, pattern_key, published)
VALUES
  ('they-were-just-people', 'collection', 'They Were Just People', $t$كانوا بشراً مثلنا$t$,
   'Just like us, only a thousand years earlier', $t$مثلنا تماماً، لكن قبل ألف عام$t$,
   $t$A poet wakes up wanting to insult someone and settles for his own face. A princess in Córdoba wears her verses where everyone can read them, and a blind poet falls for a voice before a face. Seven poems where a life from centuries ago looks exactly like yours.$t$,
   'Poem', $t$قصيدة$t$, '#8C3A1E', 'pajarita', true);

INSERT INTO public.collection_poems (collection_id, position, poem_id)
SELECT c.id, a.position::integer, a.poem_id
FROM public.collections c
CROSS JOIN LATERAL unnest(ARRAY[75173,45678,86612,80768,89758,63123,57434]) WITH ORDINALITY AS a(poem_id, position)
WHERE c.slug = 'they-were-just-people';

SELECT c.slug, c.published, cp.position, cp.poem_id, p.title_en
FROM public.collections c
JOIN public.collection_poems cp ON cp.collection_id = c.id
JOIN public.poems p ON p.id = cp.poem_id
WHERE c.slug = 'they-were-just-people'
ORDER BY cp.position;

COMMIT;
