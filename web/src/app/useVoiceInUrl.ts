import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { usePrefs } from '@core/hooks';
import { withVoiceParams } from '@core/logic/voiceLink';

/**
 * While a poem is open, its address shows the voice and source that will play (?voice=Orus&source=auto), so copying
 * the address shares the recitation as heard. replaceState: no history entries, and the navigation stamp is kept.
 * Hash routing (preview builds) is left alone: a query inside the hash would change the route.
 */
export function useVoiceInUrl() {
  const [loc] = useLocation();
  const prefs = usePrefs().data;
  const voice = prefs?.voice;
  const source = prefs?.recitationSource;
  useEffect(() => {
    if (import.meta.env.VITE_HASH_ROUTER === '1' || !loc.startsWith('/p/') || !voice || !source) return;
    const sync = () => {
      const next = withVoiceParams(window.location.href, voice, source);
      if (next !== window.location.href) window.history.replaceState(window.history.state, '', next);
    };
    sync();
    // A sheet (the voice picker) is its own history entry: picking a voice rewrites that entry, then closing the
    // sheet goes back to the entry beneath, which still has the old voice. Re-sync whenever history moves.
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [loc, voice, source]);
}
