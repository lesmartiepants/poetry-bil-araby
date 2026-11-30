-- They Were Just People: intro v2, leading with the modern parallels (selfie roast, meme,
-- slogan T-shirt, diss track, gossip, voice note, lockdown). Card: editorial/collections/they-were-just-people.md.
-- Runs through `supabase db query --linked -f`; the final statement is COMMIT (or ROLLBACK for a dry run).
BEGIN;

UPDATE public.collections
SET intro = $t$A 7th-century selfie roast. A poet memeing the most famous opening in Arabic verse. A princess wearing her lines like a slogan T-shirt, a breakup diss track, three sisters gossiping, a crush on a voice note, and a man who stayed home for fifty years long before lockdown. Seven poems from people who were exactly like us.$t$
WHERE slug = 'they-were-just-people'
  AND intro LIKE 'A poet wakes up wanting to insult someone%';

DO $g$ BEGIN
  IF (SELECT intro FROM public.collections WHERE slug = 'they-were-just-people') NOT LIKE 'A 7th-century selfie roast.%' THEN
    RAISE EXCEPTION 'Intro was not updated (unexpected current value)';
  END IF;
END $g$;

SELECT slug, intro FROM public.collections WHERE slug = 'they-were-just-people';

COMMIT;
