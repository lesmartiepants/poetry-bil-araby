-- Collection retitled "Some Things Never Change · ما أشبه الليلة بالبارحة" (slug kept as they-were-just-people
-- so links and progress keep working), with the intro's lockdown line rewritten as a question to the reader.
-- Card: editorial/collections/they-were-just-people.md.
-- Runs through `supabase db query --linked -f`; the final statement is COMMIT (or ROLLBACK for a dry run).
BEGIN;

UPDATE public.collections
SET title_en = 'Some Things Never Change',
    title_ar = $t$ما أشبه الليلة بالبارحة$t$,
    intro = $t$A 7th-century selfie roast. A poet memeing the most famous opening in Arabic verse. A princess wearing her lines like a slogan T-shirt, a breakup diss track, three sisters gossiping, and a crush on a voice note. And remember how you felt during lockdown? One poet stayed home for fifty years. Seven poems from people who were exactly like us.$t$
WHERE slug = 'they-were-just-people'
  AND title_en = 'They Were Just People';

DO $g$ BEGIN
  IF (SELECT title_en FROM public.collections WHERE slug = 'they-were-just-people') <> 'Some Things Never Change' THEN
    RAISE EXCEPTION 'Title was not updated (unexpected current value)';
  END IF;
END $g$;

SELECT slug, title_en, title_ar, intro FROM public.collections WHERE slug = 'they-were-just-people';

COMMIT;
