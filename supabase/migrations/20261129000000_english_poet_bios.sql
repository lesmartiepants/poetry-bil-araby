ALTER TABLE public.poets ADD COLUMN IF NOT EXISTS bio_en text;

-- Earlier explanation requests copied the Arabic profile into a per-poem cache.
-- Keep Meaning, review metadata, and any independently written Poet note.
UPDATE public.poem_ai_text AS ai
SET payload = ai.payload - 'poet'
FROM public.poems AS poem
JOIN public.poets AS poet ON poet.id = poem.poet_id
WHERE ai.poem_id = poem.id
  AND ai.kind = 'explanation'
  AND ai.key = ''
  AND ai.reviewed_at IS NULL
  AND poet.bio ~ '[ء-ي]'
  AND ai.payload ->> 'poet' = poet.bio;
