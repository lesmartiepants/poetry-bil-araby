-- Continue reading (#820): the poem last read in each tab (finished or not), kept per account so it follows the reader across devices.
-- One row per (user, tab). A null poem_id is a cleared slot: it keeps updated_at so the newest record wins on merge.
-- Not in user_settings.prefs: that blob is rewritten whole on every save, and this changes on every poem left.

CREATE TABLE IF NOT EXISTS public.reading_place (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tab text NOT NULL CHECK (tab IN ('journey', 'explore', 'library')),
  poem_id integer NULL,
  slug text,
  line integer,
  line_count integer,
  y integer,
  device text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tab)
);

ALTER TABLE public.reading_place ENABLE ROW LEVEL SECURITY;

-- Users can only read and modify their own places
DROP POLICY IF EXISTS "Users can view own reading place" ON public.reading_place;
CREATE POLICY "Users can view own reading place" ON public.reading_place
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own reading place" ON public.reading_place;
CREATE POLICY "Users can insert own reading place" ON public.reading_place
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own reading place" ON public.reading_place;
CREATE POLICY "Users can update own reading place" ON public.reading_place
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own reading place" ON public.reading_place;
CREATE POLICY "Users can delete own reading place" ON public.reading_place
  FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reading_place TO authenticated;
