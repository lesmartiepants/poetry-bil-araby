// Query hooks over `api`, shared by features. React, but no DOM.
import { useCallback, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type PoemFilter } from './api';
import type { Prefs, Progress } from './types';
import { steerQuery } from './logic/guide';
import { applyVoiceChoice, linkVoice } from './logic/voiceLink';

export const qk = {
  poem: (id: string) => ['poem', id] as const,
  poems: (f: PoemFilter) => ['poems', f] as const,
  prefs: ['prefs'] as const,
  account: ['account'] as const,
  keeps: ['keeps'] as const,
  lists: ['lists'] as const,
  follows: ['follows'] as const,
  reads: ['reads'] as const,
  progress: ['progress'] as const,
  lastRead: ['last-read'] as const,
};

export const accountQueryKeys = [qk.account, qk.prefs, qk.keeps, qk.lists, qk.follows, qk.reads, qk.progress, qk.lastRead];

export const usePoem = (id: string) => useQuery({ queryKey: qk.poem(id), queryFn: () => api.poems.get(id), enabled: !!id, retry: false });
export const usePoems = (f: PoemFilter) => useQuery({ queryKey: qk.poems(f), queryFn: () => api.poems.list(f) });
export const usePoets = () => useQuery({ queryKey: ['poets'], queryFn: () => api.poets.list() });
export const usePoet = (slug: string) => useQuery({ queryKey: ['poet', slug], queryFn: () => api.poets.get(slug), retry: false });
export const useFeaturedPoet = () => useQuery({ queryKey: ['featured-poet'], queryFn: () => api.poets.featured() });
export const useAppearsIn = (slug: string) => useQuery({ queryKey: ['appears-in', slug], queryFn: () => api.poets.appearsIn(slug) });
export const useFeelings = () => useQuery({ queryKey: ['feelings'], queryFn: () => api.explore.feelings() });
export const useEras = () => useQuery({ queryKey: ['eras'], queryFn: () => api.explore.eras() });
export const useBands = () => useQuery({ queryKey: ['bands'], queryFn: () => api.explore.bands() });
export const useExplanation = (id: string, on = true) => useQuery({ queryKey: ['explanation', id], queryFn: () => api.ai.explanation(id), enabled: on, retry: false });
export const useGloss = (id: string, line: number, word: number, on = true, details = false) =>
  useQuery({ queryKey: [details ? 'gloss-details' : 'gloss', id, line, word], queryFn: () => api.ai.gloss(id, line, word, details), enabled: on && line >= 0, retry: false });
/** 2.17 The doors for a poem, steered by the guide's settings: changing one changes the doors. */
export function useDoors(id: string | null | undefined) {
  const prefs = usePrefs().data;
  return useQuery({ queryKey: ['doors', id, steerQuery(prefs)], queryFn: () => api.ai.doors(id!, prefs), enabled: !!id && !!prefs, retry: false });
}
export const useLastRead = () => useQuery({ queryKey: qk.lastRead, queryFn: () => api.library.lastRead() });
export const useTonight = () => useQuery({ queryKey: ['tonight'], queryFn: () => api.journey.tonight() });
export const useCollections = (kind?: 'collection' | 'journey') => useQuery({ queryKey: ['collections', kind], queryFn: () => api.collections.all(kind) });
export const useCollection = (slug: string) => useQuery({ queryKey: ['collection', slug], queryFn: () => api.collections.get(slug), retry: false });
export const useProgress = () => useQuery({ queryKey: qk.progress, queryFn: () => api.collections.progress() });
export const useSearch = (q: string) => useQuery({ queryKey: ['search', q], queryFn: () => api.search.search(q), enabled: q.trim().length > 1 });
export const useAccount = () => useQuery({ queryKey: qk.account, queryFn: () => api.profile.account() });
export const useKeeps = () => useQuery({ queryKey: qk.keeps, queryFn: () => api.keeps.list() });
export const useLists = () => useQuery({ queryKey: qk.lists, queryFn: () => api.lists.all() });
export const useFollows = () => useQuery({ queryKey: qk.follows, queryFn: () => api.library.follows() });
export const useReads = () => useQuery({ queryKey: qk.reads, queryFn: () => api.library.reads() });

/** Your settings, with the voice and source of the link you opened on top for this visit (core/logic/voiceLink.ts). */
export function usePrefs() {
  const choice = useSyncExternalStore(linkVoice.subscribe, linkVoice.get, linkVoice.get);
  const select = useCallback((p: Prefs) => applyVoiceChoice(p, choice), [choice]);
  return useQuery({ queryKey: qk.prefs, queryFn: () => api.profile.get(), staleTime: Infinity, select });
}
export function useSetPrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Prefs>) => api.profile.set(patch),
    scope: { id: 'reading-preferences' },
    onMutate: (patch) => {
      linkVoice.drop(patch); // picking a voice or source yourself replaces the link's
      const prev = qc.getQueryData<Prefs>(qk.prefs);
      if (prev) qc.setQueryData(qk.prefs, { ...prev, ...patch });
    },
    onSuccess: (p) => qc.setQueryData(qk.prefs, p),
    onError: () => qc.invalidateQueries({ queryKey: qk.prefs }),
  });
}
export function useSetProgress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (progress: Progress) => api.collections.setProgress(progress),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.progress }),
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  // refetchType 'all' so a screen that mounts next (e.g. keep after sign-in) never reads stale data.
  return (...keys: (readonly unknown[])[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k, refetchType: 'all' })));
}
