-- New visitors start on Orus, the male voice the curated recitations were pre-generated in (2026-11-30).
-- The V1 seed set "Zephyr", which overrode the app's DEFAULT_VOICE and skipped the stored recordings.
-- Only the default changes: a voice a reader picked themselves (user_settings.prefs) is left alone.
UPDATE public.settings_defaults
SET prefs = jsonb_set(prefs, '{voice}', '"Orus"'), updated_at = now()
WHERE id AND prefs->>'voice' = 'Zephyr';
