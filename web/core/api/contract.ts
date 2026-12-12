// The data contract every source implements. Features call `api` only.
import type {
  Band, Collection, Door, Era, Explanation, FeaturedPoet, Feeling, Gloss, Poem, PoemSummary, Poet, Prefs,
  Progress, SearchResults, Tonight, UserList,
} from '../types';
import type { Slot, SyncedPlace, Tab } from '../logic/continueReading';

export interface PoemFilter {
  feeling?: string;
  era?: string;
  band?: string;
  length?: string;
  poet?: string;
}

export interface PoemsApi {
  get(idOrSlug: string): Promise<Poem>;
  /** Next poem; `prefs` steers the draw by the guide's settings (12.5). */
  next(excludeIds: string[], prefs?: Prefs): Promise<PoemSummary>;
  list(filter: PoemFilter): Promise<PoemSummary[]>;
}
export interface AiApi {
  explanation(poemId: string): Promise<Explanation>;
  gloss(poemId: string, line: number, word: number, details?: boolean): Promise<Gloss>;
  /** 2.17 The guide's three doors, steered by the guide's settings. */
  doors(poemId: string, prefs?: Prefs): Promise<Door[]>;
}
/** A recitation: one audio file for the whole poem, with the second each verse line begins. */
export interface Recitation {
  /** Absolute URL of the audio; null where nothing is generated (mocks), so the player keeps time itself. */
  url: string | null;
  lineStarts: number[];
  wordStarts?: (number | null)[][];
  duration: number;
}
export interface TtsApi {
  /** The recording for this poem and voice, generating it on a miss (the REST fallback). */
  recitation(poemId: string, voice: string): Promise<Recitation>;
  /** The stored recording if there is one. Never generates. */
  stored(poemId: string, voice: string): Promise<Recitation | null>;
  /** Opens the Gemini Live stream (server-sent events of PCM chunks) for these lines. Rejects when it cannot start. */
  live(text: string, voice: string, signal: AbortSignal, systemInstruction?: string): Promise<Response>;
}
export interface PoetsApi {
  list(): Promise<Poet[]>;
  get(slug: string): Promise<Poet>;
  featured(): Promise<FeaturedPoet>;
  appearsIn(slug: string): Promise<Collection[]>;
}
export interface ExploreApi {
  feelings(): Promise<Feeling[]>;
  eras(): Promise<Era[]>;
  bands(): Promise<Band[]>;
}
export interface ProfileApi {
  get(): Promise<Prefs>;
  set(patch: Partial<Prefs>): Promise<Prefs>;
  account(): Promise<{ signedIn: boolean; id?: string; provider?: 'apple' | 'google'; name?: string }>;
  signIn(provider: 'apple' | 'google'): Promise<void>;
  signOut(): Promise<void>;
}
export interface KeepsApi {
  list(): Promise<string[]>; // kept poem ids, most recent first
  keep(poemId: string): Promise<void>;
  unkeep(poemIds: string[]): Promise<void>;
}
export interface ListsApi {
  all(): Promise<UserList[]>;
  create(input: { name: string; colour: string; iconLetter: string }): Promise<UserList>;
  update(id: string, patch: Partial<Pick<UserList, 'name' | 'colour' | 'iconLetter'>>): Promise<UserList>;
  remove(id: string): Promise<void>;
  setPoemLists(poemId: string, listIds: string[]): Promise<void>;
}
export interface LibraryApi {
  follows(): Promise<string[]>;
  follow(slug: string, on: boolean): Promise<void>;
  reads(): Promise<Record<string, number>>;
  markRead(poemId: string): Promise<void>;
  /** The last poem the reader finished (signed out: on this device), for Pathways. */
  lastRead(): Promise<string | null>;
}
export interface JourneyApi {
  tonight(): Promise<Tonight>;
  journeys(): Promise<Collection[]>;
}
export interface CollectionsApi {
  all(kind?: 'collection' | 'journey'): Promise<Collection[]>;
  get(slug: string): Promise<Collection>;
  progress(): Promise<Progress[]>;
  setProgress(p: Progress): Promise<void>;
}
export interface SearchApi {
  search(q: string): Promise<SearchResults>;
}
export interface ShareApi {
  /** The saved image of one card (1080 × 1350 PNG), or null where no server renders cards (mocks). */
  cardUrl(input: { poemId: string; lines?: number[]; en: boolean; colourway: string; dedication?: string; card: number; link?: string }): string | null;
  link(poem: { slug: string }): string;
}

export interface PlacesApi {
  /** The signed-in reader's unfinished place per tab (cleared records included); nothing when signed out. */
  get(): Promise<SyncedPlace[]>;
  set(tab: Tab, place: Slot): Promise<void>;
}

export interface Api {
  poems: PoemsApi;
  ai: AiApi;
  tts: TtsApi;
  poets: PoetsApi;
  explore: ExploreApi;
  profile: ProfileApi;
  keeps: KeepsApi;
  lists: ListsApi;
  library: LibraryApi;
  places: PlacesApi;
  journey: JourneyApi;
  collections: CollectionsApi;
  search: SearchApi;
  share: ShareApi;
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = 'NotFoundError';
  }
}
