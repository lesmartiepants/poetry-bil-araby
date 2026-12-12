// The app shell: routes, providers, overlays and reading prefs on the page.
import { useEffect, useState, type ReactNode } from 'react';
import { Redirect, Route, Router, Switch, useLocation } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountQueryKeys, useAccount, usePrefs } from '@core/hooks';
import { isAvailable, type Domain } from '@core/sources';
import { readJSON } from '@core/storage';
import { Coming, Pending, Toast } from '@ds/primitives';
import { useOverlay } from '@components/overlays';
import { forgetSignIn, readSignIn } from '@components/signInIntent';
import { useResolvedPage } from '@components/pagePreference';
import { useTabMemory } from '@components/navigation';
import { useSyncPlaces } from '@components/continueReading';
import { TabBar } from './TabBar';
import { DeveloperModeSetting, DevPanel } from '../features/shell/DevPanel';
import { Splash } from '../features/shell/Splash';
import { AppearanceControls, ReaderScreen } from '../features/reader/ReaderScreen';
import { Player, useDefaultVoice } from '../features/listening/Player';
import { useVoiceInUrl } from './useVoiceInUrl';
import { openWordStream } from '../features/listening/liveStream';
import { AllPoets, EraShelves, ExploreHub, FeelingShelves, OneShelf } from '../features/explore/Explore';
import { FollowAfterSignIn, PoetScreen } from '../features/poet/PoetScreen';
import { KeepFlow, KeepListsSheet, ListIcon, NewListSheet, SignInSheet } from '../features/keep/Keep';
import { ShareScreen } from '../features/share/Share';
import { AllLists, FollowedPoets, LibraryHub, ListScreen } from '../features/library/Library';
import { JourneyReaderEnd, JourneyScreen, StepDone, TonightScreen } from '../features/journey/Journey';
import { AllCollections, CollectionScreen } from '../features/collections/Collections';
import { SearchScreen } from '../features/search/Search';
import { AppearanceScreen, GuideScreen, MovesScreen, ReciterScreen, TranslationScreen, YouHub } from '../features/you/You';

import { Landing } from '../features/onboarding/Finish';
import { Welcome } from '../features/onboarding/Welcome';
import { completeWelcome, landingPath, writeDraft } from '../features/onboarding/model';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1, retryDelay: 500 } } });
const FONT_VAR = { amiri: 'var(--font-amiri)', naskh: 'var(--font-naskh)', scheherazade: 'var(--font-scheherazade)' };

function PrefsOnPage() {
  const p = usePrefs().data;
  const page = useResolvedPage(p);
  useEffect(() => {
    if (!p) return;
    const root = document.documentElement;
    root.dataset.page = page;
    root.style.setProperty('--reading-font', FONT_VAR[p.font]);
    root.style.setProperty('--reading-size', `var(--verse-${p.textSize})`);
  }, [p, page]);
  return null;
}

function Overlays() {
  const [, nav] = useLocation();
  const { overlay, toast } = useOverlay();
  return (
    <>
      {overlay?.type === 'keep' && <KeepFlow key={overlay.poemId} poemId={overlay.poemId} />}
      {overlay?.type === 'follow' && <FollowAfterSignIn key={overlay.poetSlug} poetSlug={overlay.poetSlug} />}
      {overlay?.type === 'keep-lists' && <KeepListsSheet poemId={overlay.poemId} />}
      {overlay?.type === 'share' && <ShareScreen poemId={overlay.poemId} />}
      {overlay?.type === 'signin' && <SignInSheet then={overlay.then} error={overlay.error} onWelcome={overlay.welcome ? () => { completeWelcome(); nav('/journey', { replace: true }); } : undefined} />}
      {toast && (
        <Toast action={toast.action} alert={toast.alert} mark={toast.mark}
          onAction={() => { toast.onAction?.(); useOverlay.getState().showToast(null); }}
          undo={toast.undo && (() => { toast.undo?.(); useOverlay.getState().showToast(null); })}>
          {toast.text}
        </Toast>
      )}
    </>
  );
}

/** Production hides screens whose data is still mocked (the spec's "coming" states). */
function Gate({ domains, children, title }: { domains: Domain[]; children: React.ReactNode; title: string }) {
  const [, nav] = useLocation();
  if (isAvailable(...domains)) return <>{children}</>;
  return <div className="screen"><Coming title={title} body="This part of the app is on its way." action={<button className="btn" onClick={() => nav('/explore', { replace: true })}>Explore poems</button>} /></div>;
}

function Home() {
  const account = useAccount();
  const welcomed = readJSON('welcomed', false);
  if (!isAvailable('journey')) return <Redirect to="/explore" replace />;
  if (welcomed) return <Redirect to="/journey" replace />;
  if (account.isPending) return <main className="screen pad"><Pending of={account} lines={3} /></main>;
  return <Redirect to={account.data?.signedIn ? '/journey' : '/welcome'} replace />;
}

function WelcomeRoute() {
  const account = useAccount();
  const prefs = usePrefs();
  const replay = history.state?.firstRunReplay === true;
  if (!replay && readJSON('welcomed', false)) return <Redirect to="/journey" replace />;
  if (!account.data) return <main className="screen pad"><Pending of={account} lines={3} /></main>;
  if (!replay && account.data.signedIn) return <Redirect to="/journey" replace />;
  if (!prefs.data) return <main className="screen pad"><Pending of={prefs} lines={3} /></main>;
  const key = account.data.id ?? (account.data.signedIn ? account.data.provider ?? 'account' : 'guest');
  return <Welcome key={key} prefs={prefs.data} signedIn={account.data.signedIn} accountKey={key} />;
}

function Routes() {
  const voice = useDefaultVoice();
  const [, nav] = useLocation();
  const [loc] = useLocation();
  useTabMemory();
  useSyncPlaces();
  useVoiceInUrl();
  useEffect(() => {
    if (loc !== '/welcome') writeDraft(null);
  }, [loc]);
  const hideTabs = loc.startsWith('/p/') || loc === '/welcome' || loc === landingPath;
  return (
    <>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/welcome"><Gate domains={['journey']} title="Welcome"><WelcomeRoute /></Gate></Route>
        <Route path={landingPath}>{() => history.state?.firstRunLanding
          ? <Gate domains={['journey', 'collections', 'poems']} title="First poem"><Landing /></Gate>
          : <Redirect to="/" replace />}</Route>
        <Route path="/journey">{() => <Gate domains={['journey']} title="Tonight’s poem"><TonightScreen /></Gate>}</Route>
        <Route path="/journey/:slug/done/:step">{(p) => <Gate domains={['journey', 'collections']} title="Journeys"><StepDone slug={p.slug} step={Number(p.step)} /></Gate>}</Route>
        <Route path="/journey/:slug">{(p) => <Gate domains={['journey', 'collections']} title="Journeys"><JourneyScreen slug={p.slug} /></Gate>}</Route>
        <Route path="/p/:id">{(p) => <Gate domains={['poems']} title="The reader"><ReaderScreen key={p.id} id={p.id} Player={Player} speakWord={openWordStream} JourneyEnd={JourneyReaderEnd} defaultVoice={voice} endNavigation={(visible, raised) => <TabBar readerVisible={visible} raised={raised} />} /></Gate>}</Route>
        <Route path="/explore">{() => <Gate domains={['explore', 'poets']} title="Explore"><ExploreHub /></Gate>}</Route>
        <Route path="/explore/poets">{() => <Gate domains={['poets']} title="All poets"><AllPoets /></Gate>}</Route>
        <Route path="/explore/feelings">{() => <Gate domains={['explore']} title="Feelings"><FeelingShelves /></Gate>}</Route>
        <Route path="/explore/eras">{() => <Gate domains={['explore']} title="Eras"><EraShelves /></Gate>}</Route>
        <Route path="/explore/collections">{() => <Gate domains={['collections']} title="Collections"><AllCollections /></Gate>}</Route>
        <Route path="/explore/:kind/:key">{(p) => <Gate domains={['explore', 'poems']} title="Explore"><OneShelf kind={p.kind as 'feeling' | 'era' | 'difficulty' | 'length'} keyName={p.key} /></Gate>}</Route>
        <Route path="/poet/:slug">{(p) => <Gate domains={['poets']} title="Poets"><PoetScreen slug={p.slug} tab="poems" /></Gate>}</Route>
        <Route path="/poet/:slug/about">{(p) => <Gate domains={['poets']} title="Poets"><PoetScreen slug={p.slug} tab="about" /></Gate>}</Route>
        <Route path="/collection/:slug">{(p) => <Gate domains={['collections']} title="Collections"><CollectionScreen slug={p.slug} /></Gate>}</Route>
        <Route path="/library">{() => <Gate domains={['keeps', 'lists', 'library']} title="Your diwan"><LibraryHub ListIcon={ListIcon} /></Gate>}</Route>
        <Route path="/library/lists">{() => <Gate domains={['lists']} title="Your lists"><AllLists ListIcon={ListIcon} ListEditor={NewListSheet} /></Gate>}</Route>
        <Route path="/library/list/:id">{(p) => <Gate domains={['lists']} title="Your lists"><ListScreen id={p.id} ListIcon={ListIcon} /></Gate>}</Route>
        <Route path="/library/poets">{() => <Gate domains={['library']} title="Poets you follow"><FollowedPoets /></Gate>}</Route>
        <Route path="/search">{() => <Gate domains={['search']} title="Search"><SearchScreen /></Gate>}</Route>
        <Route path="/you">{() => <YouHub developerSettings={<DeveloperModeSetting />} onReplay={isAvailable('journey') ? () => { writeDraft(null); nav('/welcome', { replace: true, state: { firstRunReplay: true } }); } : undefined} />}</Route>
        <Route path="/you/appearance">{() => <AppearanceScreen Controls={AppearanceControls} />}</Route>
        <Route path="/you/moves">{() => <Gate domains={['journey']} title="What moves you"><MovesScreen /></Gate>}</Route>
        <Route path="/you/guide">{() => <Gate domains={['journey']} title="The guide"><GuideScreen /></Gate>}</Route>
        <Route path="/you/reciter">{() => <ReciterScreen />}</Route>
        <Route path="/you/translation">{() => <TranslationScreen />}</Route>
        <Route><div className="screen"><Coming title="Nothing here" body="This page doesn’t exist." action={<button className="btn" onClick={() => nav('/explore', { replace: true })}>Explore poems</button>} /></div></Route>
      </Switch>
      {!hideTabs && <TabBar />}
    </>
  );
}

function AuthSync({ supabase, children }: { supabase: SupabaseClient | null; children: ReactNode }) {
  const [intent, setIntent] = useState(() => supabase ? readSignIn() : null);

  useEffect(() => {
    if (!supabase) return;
    let previousUser: string | null | undefined;
    let reset: number | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user.id ?? null;
      if (user === previousUser) return;
      previousUser = user;
      window.clearTimeout(reset);
      // Let Supabase finish its auth callback before queries request a session.
      reset = window.setTimeout(() => {
        for (const queryKey of accountQueryKeys) void queryClient.resetQueries({ queryKey, exact: true });
      }, 0);
    });
    return () => { window.clearTimeout(reset); data.subscription.unsubscribe(); };
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !intent) return;
    let active = true;
    const finish = (signedIn: boolean) => {
      if (!active) return;
      forgetSignIn();
      const target = new URL(intent.returnTo, window.location.origin);
      if (signedIn && intent.welcome) {
        completeWelcome();
        if (target.hash === '#/welcome') target.hash = '#/journey';
        else target.pathname = target.pathname.replace(/\/welcome$/, '/journey');
      }
      window.history.replaceState(window.history.state, '', target);
      const open = useOverlay.getState().open;
      if (!signedIn) open({ type: 'signin', then: intent.then, welcome: intent.welcome, error: 'Sign-in didn’t finish. Try again.' });
      else if (intent.then) open(intent.then);
      setIntent(null);
    };
    void supabase.auth.getSession().then(
      ({ data, error }) => finish(!error && !!data.session),
      () => finish(false),
    );
    return () => { active = false; };
  }, [supabase, intent]);

  if (intent) return <main className="screen pad" aria-busy="true">Signing in…</main>;
  return <>{children}</>;
}

export function App({ supabase = null }: { supabase?: SupabaseClient | null }) {
  const [splash, setSplash] = useState(() => readJSON('welcomed', false) && !sessionStorage.getItem('splashed'));
  useEffect(() => {
    if (!splash) return;
    const t = setTimeout(() => { sessionStorage.setItem('splashed', '1'); setSplash(false); }, 900);
    return () => clearTimeout(t);
  }, [splash]);
  const hash = import.meta.env.VITE_HASH_ROUTER === '1';
  return (
    <QueryClientProvider client={queryClient}>
      <AuthSync supabase={supabase}>
        <PrefsOnPage />
        <Router base={hash ? '' : import.meta.env.BASE_URL.replace(/\/$/, '')} hook={hash ? useHashLocation : undefined}>
          <div className="app-frame">
            <Routes />
            <Overlays />
            <DevPanel />
          </div>
        </Router>
      </AuthSync>
      {splash && <Splash />}
    </QueryClientProvider>
  );
}
