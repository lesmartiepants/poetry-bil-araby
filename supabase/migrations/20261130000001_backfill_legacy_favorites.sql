-- The Favorites trigger assigned membership to new keeps only. Create the
-- default list for readers who have catalog keeps but haven't kept a poem since.
INSERT INTO public.user_lists (user_id, name, colour, is_default)
SELECT DISTINCT user_id, 'Favorites', '#4A1620', true
FROM public.saved_poems
WHERE poem_id IS NOT NULL
ON CONFLICT (user_id) WHERE is_default DO NOTHING;

-- The first keep handled by the trigger creates Favorites in the same
-- transaction. Only backfill keeps that predate the list, so a later keep
-- deliberately taken out of Favorites stays out.
UPDATE public.saved_poems AS s
SET list_ids = array_prepend(l.id, s.list_ids)
FROM public.user_lists AS l
WHERE l.user_id = s.user_id
  AND l.is_default
  AND s.poem_id IS NOT NULL
  AND (s.saved_at IS NULL OR s.saved_at < l.created_at)
  AND NOT (l.id = ANY(s.list_ids));
