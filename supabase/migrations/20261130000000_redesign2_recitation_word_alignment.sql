-- Optional timing for this exact audio object and poem text revision.
-- Legacy recordings retain their original verse timings until backfilled.
ALTER TABLE public.poem_audio ADD COLUMN IF NOT EXISTS word_alignment jsonb;
