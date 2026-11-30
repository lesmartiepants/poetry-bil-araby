-- As They Saw It: Tonight nights 50-60 (2027-01-13 .. 2027-01-23), appended after the launch queue.
-- Source roster: editorial/tonight.md (nights 50-60) and editorial/ideas/as-they-saw-it.md.
-- Also corrects two English poet names: Bishr ibn Burd -> Bashshar ibn Burd (2704), Ibn Zumruk -> Ibn Zamrak (2986).
-- Runs through `supabase db query --linked -f`; the final statement is COMMIT (or ROLLBACK for a dry run).
BEGIN;

DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM public.featured_poems WHERE date BETWEEN '2027-01-13' AND '2027-01-23') THEN
    RAISE EXCEPTION 'A Tonight date in 2027-01-13..2027-01-23 is already claimed';
  END IF;
  IF (SELECT count(*) FROM public.poems WHERE id = ANY(ARRAY[86112,86612,86103,86339,57434,75173,89757,73946,80768,45678,63123])) <> 11 THEN
    RAISE EXCEPTION 'A Tonight poem is missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.poems
    WHERE id = ANY(ARRAY[86112,86612,86103,86339,57434,75173,89757,73946,80768,45678,63123])
      AND array_length(string_to_array(content, '*'), 1)
          IS DISTINCT FROM array_length(string_to_array(coalesce(cached_translation, ''), '*'), 1)
  ) THEN
    RAISE EXCEPTION 'A Tonight poem has misaligned Arabic and English';
  END IF;
  IF EXISTS (SELECT 1 FROM public.featured_poems WHERE poem_id = ANY(ARRAY[86112,86612,86103,86339,57434,75173,89757,73946,80768,45678,63123])) THEN
    RAISE EXCEPTION 'A Tonight poem is already scheduled';
  END IF;
END $g$;

UPDATE public.poets SET name_en = 'Bashshar ibn Burd' WHERE id = 2704 AND name = 'بشار بن برد' AND name_en = 'Bishr ibn Burd';
UPDATE public.poets SET name_en = 'Ibn Zamrak' WHERE id = 2986 AND name = 'ابن زمرك' AND name_en = 'Ibn Zumruk';

INSERT INTO public.featured_poems (date, poem_id, reason) VALUES
  ('2027-01-13'::date, 86112, $t$A 9th-century street-food video. A Baghdad baker turns a ball of dough into a full moon in the time it takes a ripple to spread across a pond.$t$),
  ('2027-01-14'::date, 86612, $t$The medieval slogan T-shirt. A princess in Córdoba is said to have had these lines embroidered on her sleeves, for anyone she passed to read.$t$),
  ('2027-01-15'::date, 86103, $t$Homesick in a new country. A prince who fled Damascus all the way to Spain spots a single palm tree in Spain and finds he has a fellow exile.$t$),
  ('2027-01-16'::date, 86339, $t$Iraqi families still drag their beds onto the roof on hot nights. Al-Sayyab remembers his daughters tickling his face up there, from a hospital bed far away.$t$),
  ('2027-01-17'::date, 57434, $t$If lockdown ever shrank your world to a few rooms, al-Ma'arri lived that way by choice for nearly fifty years. Blind and rarely leaving his house in Ma'arra, he said he lived in three prisons: his blindness, his house, and his soul inside his body.$t$),
  ('2027-01-18'::date, 75173, $t$A 7th-century selfie roast. Al-Hutay'a woke up in the mood to insult somebody and couldn't find anyone, so, the story goes, he caught his own reflection and turned on his own face.$t$),
  ('2027-01-19'::date, 89757, $t$Like standing in front of a museum mural and half-expecting the figures to move. Al-Buhturi visits the ruined Persian palace at Ctesiphon, whose arch still stands in Iraq today, and has to touch the painted soldiers to be sure they aren't real.$t$),
  ('2027-01-20'::date, 73946, $t$Some buildings come with a caption. Ibn Zamrak wrote palace poems in the building's own voice, and in Granada's Alhambra, verses like his are still carved into walls you can walk past today.$t$),
  ('2027-01-21'::date, 80768, $t$The medieval diss track. After their breakup, Wallada wrote four lines about her ex glaring at her sideways whenever she walked in, and people are still quoting them a thousand years later.$t$),
  ('2027-01-22'::date, 45678, $t$For centuries, Arabic poems opened with a man weeping at an abandoned campsite. Abu Nuwas looks at him and asks the obvious question: why not just sit down and have a drink?$t$),
  ('2027-01-23'::date, 63123, $t$Ever fallen for someone from their voice note? Bashshar, blind from birth, says the ear can fall in love before the eye, and tells everyone teasing him exactly why.$t$);

SELECT f.date, f.poem_id, po.name_en AS poet, left(f.reason, 60) AS reason
FROM public.featured_poems f JOIN public.poems p ON p.id = f.poem_id JOIN public.poets po ON po.id = p.poet_id
WHERE f.date BETWEEN '2027-01-13' AND '2027-01-23' ORDER BY f.date;

COMMIT;
