import type { SignInAction } from './overlays';

// TODO(apple-sign-in, #842): Sign in with Apple isn't ready for production (provider not finished in Supabase).
// It shows in dev builds, or anywhere VITE_APPLE_SIGNIN=1 is set; production offers Google only.
// Turn it back on before an App Store release, which requires it alongside Google.
export const APPLE_SIGN_IN = import.meta.env.DEV || import.meta.env.VITE_APPLE_SIGNIN === '1';
/** How the sign-in copy names the providers on offer. */
export const SIGN_IN_PROVIDERS = APPLE_SIGN_IN ? 'Apple or Google' : 'Google';

const key = 'pba.sign-in-intent';
const maxAge = 15 * 60 * 1000;

interface SignInIntent {
  returnTo: string;
  startedAt: number;
  then?: SignInAction;
  welcome?: boolean;
}

export function authReturnUrl() {
  return window.location.origin;
}

export function rememberSignIn(then?: SignInAction, welcome?: boolean) {
  const { pathname, search, hash } = window.location;
  const intent: SignInIntent = { returnTo: pathname + search + hash, startedAt: Date.now(), then, welcome };
  sessionStorage.setItem(key, JSON.stringify(intent));
  // A sign-in abandoned in the previous app (/old) must not capture this one (see index.html).
  sessionStorage.removeItem('pba.legacy-sign-in');
}

export function forgetSignIn() {
  try { sessionStorage.removeItem(key); } catch { /* blocked storage */ }
}

export function readSignIn(): SignInIntent | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const intent = JSON.parse(raw) as SignInIntent;
    if (typeof intent.returnTo !== 'string' || !Number.isFinite(intent.startedAt) ||
        Date.now() - intent.startedAt > maxAge) return null;
    const url = new URL(intent.returnTo, window.location.origin);
    const base = import.meta.env.BASE_URL.replace(/\/$/, '');
    if (url.origin !== window.location.origin ||
        (url.pathname !== base && !url.pathname.startsWith(base + '/'))) return null;
    if (intent.welcome !== undefined && typeof intent.welcome !== 'boolean') return null;
    if (intent.welcome && (intent.then || (url.pathname !== base + '/welcome' && url.hash !== '#/welcome'))) return null;
    const action = intent.then;
    if (action && !(
      (action.type === 'keep' && typeof action.poemId === 'string' && /^\d+$/.test(action.poemId)) ||
      (action.type === 'follow' && typeof action.poetSlug === 'string' && action.poetSlug.length > 0)
    )) return null;
    return intent;
  } catch {
    return null;
  }
}

// Earlier /new builds kept their own session. Move it to Supabase’s shared
// project key once, without replacing a session the main app already holds.
export function moveSavedSessionToSharedKey(supabaseUrl: string) {
  try {
    const previous = localStorage.getItem('pba-auth');
    if (!previous) return;
    const project = new URL(supabaseUrl).hostname.split('.')[0];
    const shared = `sb-${project}-auth-token`;
    if (!localStorage.getItem(shared)) localStorage.setItem(shared, previous);
    localStorage.removeItem('pba-auth');
  } catch {
    // Storage may be unavailable in some browser contexts.
  }
}
