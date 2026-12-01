// Mock implementation of every domain. Per-user state lives in the storage
// interface so it survives a reload, like the real thing.
import type { Api, PoemFilter } from '../contract';
import { NotFoundError } from '../contract';
import type { Poem, PoemSummary, Prefs, Progress, UserList } from '../../types';
import type { SyncedPlace } from '../../logic/continueReading';
import { BANDS, COLLECTIONS, ERAS, FEATURED_NOTE, FEELINGS, POEMS, POETS } from './fixtures';
import { DEFAULT_PREFS, mergePrefs } from '../../logic/prefs';
import { normalizeArabic, stripMarks } from '../../logic/arabic';
import { byFit, chooseDoors, doorPools, parseSteer, wordDoors, steerQuery, uniqueHooks, type GuideRow } from '../../logic/guide';
import { readJSON, writeJSON } from '../../storage';
import poemLengths from '../../logic/poem-lengths.json';

const wait = <T>(v: T, ms = 60): Promise<T> => new Promise((r) => setTimeout(() => r(v), ms));
const summary = ({ lines: _l, feelingKeys: _f, band: _b, readingMinutes: _r, ...s }: Poem): PoemSummary => s;
const findPoem = (idOrSlug: string) => POEMS.find((p) => p.id === idOrSlug || p.slug === idOrSlug);
const K = { prefs: 'mock.prefs', account: 'mock.account', keeps: 'mock.keeps', lists: 'mock.lists', follows: 'mock.follows', reads: 'mock.reads', lastRead: 'mock.lastRead', progress: 'mock.progress', readingPlace: 'mock.readingPlace' };

// The guide runs the same rules as the server (core/logic/guide.js) over the fixtures.
type MockRow = GuideRow & { poem: Poem };
const fixtureMotifs: Record<string, string[]> = {
  qadhan: ['tears'],
  araka: ['tears'],
};
function guideRow(p: Poem): MockRow {
  const mood = p.feelingKeys[0] ?? null;
  return {
    poem: p, id: p.id, title: p.titleAr, title_en: p.titleEn, poet_id: p.poetSlug, poet_en: p.poetEn, era_id: p.eraKey, era_key: p.eraKey,
    mood_primary: mood, mood_label: FEELINGS.find((f) => f.key === mood)?.en.toLowerCase(),
    feeling_keys: p.feelingKeys, motif_keys: fixtureMotifs[p.slug], arabic: p.lines.map((l) => l.ar).join(' * '),
  };
}
const steerOf = (prefs?: Prefs) => parseSteer(Object.fromEntries(new URLSearchParams(steerQuery(prefs))));
const bandOfRow = (_s: unknown, r: GuideRow) => (r as MockRow).poem.band;

function lists(): UserList[] {
  return readJSON<UserList[]>(K.lists, []);
}
function saveLists(l: UserList[]) {
  writeJSON(K.lists, l);
}
function ensureFavorites(): UserList[] {
  const l = lists();
  if (!l.some((x) => x.isDefault)) {
    l.unshift({ id: 'favorites', name: 'Favorites', colour: '#4A1620', iconLetter: '', isDefault: true, poemIds: [], updatedAt: Date.now() });
    saveLists(l);
  }
  return l;
}

function filterPoems(f: PoemFilter): Poem[] {
  const lengthBand = poemLengths.find((item) => item.key === f.length);
  if (f.length !== undefined && !lengthBand) return [];
  return POEMS.filter((p) =>
    (!f.feeling || p.feelingKeys.includes(f.feeling)) &&
    (!f.era || p.eraKey === f.era) &&
    (!f.band || p.band === f.band) &&
    (!f.poet || p.poetSlug === f.poet) &&
    (!lengthBand || (p.lines.length >= lengthBand.min && (lengthBand.max === null || p.lines.length <= lengthBand.max))));
}

export const mockApi: Api = {
  poems: {
    async get(idOrSlug) {
      const p = findPoem(idOrSlug);
      if (!p) throw new NotFoundError('poem');
      return wait(p);
    },
    async next(exclude, prefs) {
      const pool = byFit(POEMS.filter((p) => !exclude.includes(p.id)).map(guideRow), steerOf(prefs), bandOfRow);
      return wait(summary(pool[0]?.poem ?? POEMS[0]));
    },
    async list(f) {
      return wait(filterPoems(f).map(summary));
    },
  },
  tts: {
    async recitation() {
      return wait({ url: null, lineStarts: [], duration: 0 });
    },
    async stored() {
      return null;
    },
    // The player's mock engine never opens a stream, but a single word can be heard (2.6): a short soft tone, in the Live stream's SSE shape.
    // Fixtures can refuse the request or substitute a transcript to exercise rejected takes.
    async live(text, _voice, signal) {
      if (Number(readJSON('mock.wordFail', 0)) === 1) throw new Error('live: refused');
      const RATE = 24000;
      const pcm = new Int16Array(Math.round(RATE * 1.2));
      for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(Math.sin((2 * Math.PI * 330 * i) / RATE) * 2500 * Math.min(1, (pcm.length - i) / 2400));
      let bin = '';
      new Uint8Array(pcm.buffer).forEach((b) => { bin += String.fromCharCode(b); });
      const enc = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(`data: ${JSON.stringify({ chunk: btoa(bin) })}\n\n`));
          c.enqueue(enc.encode(`data: ${JSON.stringify({ transcript: readJSON('mock.wordTranscript', text) })}\n\n`));
          const t = setTimeout(() => { c.enqueue(enc.encode(`data: ${JSON.stringify({ done: true })}\n\n`)); c.close(); }, 250);
          signal.addEventListener('abort', () => { clearTimeout(t); try { c.close(); } catch { /* already closed */ } });
        },
      });
      await wait(null, 350); // long enough to see the spinner
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    },
  },
  ai: {
    async explanation(poemId) {
      const p = findPoem(poemId);
      if (!p) throw new NotFoundError('poem');
      const poet = POETS.find((x) => x.slug === p.poetSlug);
      return wait({
        meaning: `${p.poetEn} turns an ordinary act into the whole of love. The speaker kisses the walls not for the stones but for the one who lived behind them, and the poem's second half says so plainly. The repetition of “dwellings” and “wall” is the point: devotion spills over onto everything she touched.`,
        poet: poet?.bio ?? '',
      }, 200);
    },
    async gloss(poemId, line, word) {
      const p = findPoem(poemId);
      const w = p?.lines[line]?.ar.split(/\s+/)[word] ?? '';
      // Line 3, word 1 stands in for the longest case: a long word, transliteration, part of speech and build line.
      if (line === 2 && word === 0) {
        return wait({
          word: 'لِلْمُسْتَنْبِحِ', translation: 'to the night caller', translit: 'lil-mustanbiḥi', root: 'ن ب ح', rootMeaning: 'barking',
          built: 'li-, “to”: the one who makes dogs bark', family: [{ ar: 'نَبَحَ', en: 'it barked' }, { ar: 'نُباح', en: 'barking' }], partOfSpeech: 'preposition + active participle · indirect object',
          meaning: 'The lost traveller who barks into the dark so the camp dogs answer and lead him to a fire and a meal.',
          otherSenses: 'one who seeks hospitality by calling out in the dark.',
        }, 150);
      }
      return wait({
        word: w, translation: 'the wall', translit: 'al-jidāra', root: 'ج د ر', rootMeaning: 'being solid', built: 'al-, “the”: a standing wall', family: [{ ar: 'جَدُرَ', en: 'to be fit' }, { ar: 'جَديرٌ', en: 'worthy' }], partOfSpeech: 'noun · object of “kiss”',
        meaning: 'the wall: here, the walls of Layla’s empty home, which he kisses one after another.',
        otherSenses: 'an enclosure; a partition. From the same root, جدير: worthy, fit for.',
      }, 150);
    },
    async doors(poemId, prefs) {
      const p = findPoem(poemId);
      if (!p) throw new NotFoundError('poem');
      const me = guideRow(p);
      const fit = (rows: MockRow[]) => byFit(rows, steerOf(prefs), bandOfRow);
      const others = POEMS.filter((x) => x.id !== p.id).map(guideRow);
      const near = others.filter((r) => r.mood_primary === me.mood_primary || r.poet_id === me.poet_id);
      const full = p.fullPoemId ? findPoem(p.fullPoemId) : undefined;
      const otherPoets = fit(others.filter((r) => r.poet_id !== me.poet_id));
      const chosen = chooseDoors(me, doorPools(me, fit(near), otherPoets, full ? guideRow(full) : null, otherPoets));
      const mood = me.mood_label ?? me.mood_primary ?? null;
      const doors = wordDoors(chosen, me, mood).map(({ row, ...copy }) => ({ poem: summary(row.poem), ...copy }));
      return wait(uniqueHooks(doors), 150);
    },
  },
  poets: {
    async list() {
      return wait([...POETS].sort((a, b) => a.nameEn.localeCompare(b.nameEn)));
    },
    async get(slug) {
      const p = POETS.find((x) => x.slug === slug);
      if (!p) throw new NotFoundError('poet');
      return wait(p);
    },
    async featured() {
      return wait({ poet: POETS.find((p) => p.slug === 'al-khansa')!, note: FEATURED_NOTE });
    },
    async appearsIn(slug) {
      const ids = POEMS.filter((p) => p.poetSlug === slug).map((p) => p.id);
      return wait(COLLECTIONS.filter((c) => c.poemIds.some((id) => ids.includes(id))));
    },
  },
  explore: {
    feelings: async () => wait(FEELINGS),
    eras: async () => wait(ERAS),
    bands: async () => wait(BANDS),
  },
  profile: {
    async get() {
      return wait(mergePrefs(DEFAULT_PREFS, readJSON<Partial<Prefs>>(K.prefs, {})), 10);
    },
    async set(patch) {
      const next = mergePrefs(DEFAULT_PREFS, { ...readJSON<Partial<Prefs>>(K.prefs, {}), ...patch });
      writeJSON(K.prefs, next);
      return wait(next, 10);
    },
    async account() {
      return wait(readJSON(K.account, { signedIn: false }), 10);
    },
    async signIn(provider) {
      writeJSON(K.account, { signedIn: true, provider, name: 'Reader' });
    },
    async signOut() {
      writeJSON(K.account, { signedIn: false });
    },
  },
  keeps: {
    async list() {
      return wait(readJSON<string[]>(K.keeps, []), 20);
    },
    async keep(poemId) {
      const k = readJSON<string[]>(K.keeps, []).filter((x) => x !== poemId);
      writeJSON(K.keeps, [poemId, ...k]);
      const l = ensureFavorites();
      const fav = l.find((x) => x.isDefault)!;
      if (!fav.poemIds.includes(poemId)) fav.poemIds.unshift(poemId);
      fav.updatedAt = Date.now();
      saveLists(l);
    },
    async unkeep(ids) {
      writeJSON(K.keeps, readJSON<string[]>(K.keeps, []).filter((x) => !ids.includes(x)));
      saveLists(lists().map((l) => ({ ...l, poemIds: l.poemIds.filter((x) => !ids.includes(x)) })));
    },
  },
  lists: {
    async all() {
      return wait(ensureFavorites().sort((a, b) => (a.isDefault ? -1 : b.isDefault ? 1 : b.updatedAt - a.updatedAt)), 20);
    },
    async create(input) {
      const l = ensureFavorites();
      const item: UserList = { id: `l${Date.now()}`, ...input, isDefault: false, poemIds: [], updatedAt: Date.now() };
      l.push(item);
      saveLists(l);
      return item;
    },
    async update(id, patch) {
      const l = lists();
      const i = l.findIndex((x) => x.id === id);
      if (i < 0) throw new NotFoundError('list');
      if (l[i].isDefault && (patch.name !== undefined)) throw new Error('Favorites can’t be renamed');
      l[i] = { ...l[i], ...patch };
      saveLists(l);
      return l[i];
    },
    async remove(id) {
      const l = lists();
      if (l.find((x) => x.id === id)?.isDefault) throw new Error('Favorites can’t be deleted');
      // Deleting a list never un-keeps its poems.
      saveLists(l.filter((x) => x.id !== id));
    },
    async setPoemLists(poemId, listIds) {
      saveLists(ensureFavorites().map((l) => {
        const has = l.poemIds.includes(poemId);
        const want = listIds.includes(l.id);
        if (has === want) return l;
        return { ...l, poemIds: want ? [poemId, ...l.poemIds] : l.poemIds.filter((x) => x !== poemId), updatedAt: Date.now() };
      }));
    },
  },
  library: {
    follows: async () => wait(readJSON<string[]>(K.follows, ['al-khansa', 'al-mutanabbi']), 20),
    async follow(slug, on) {
      const f = readJSON<string[]>(K.follows, ['al-khansa', 'al-mutanabbi']).filter((x) => x !== slug);
      writeJSON(K.follows, on ? [slug, ...f] : f);
    },
    reads: async () => wait(readJSON<Record<string, number>>(K.reads, {}), 20),
    async markRead(poemId) {
      const r = readJSON<Record<string, number>>(K.reads, {});
      r[poemId] = (r[poemId] ?? 0) + 1;
      writeJSON(K.reads, r);
      writeJSON(K.lastRead, poemId);
    },
    lastRead: async () => wait(readJSON<string | null>(K.lastRead, null), 20),
  },
  journey: {
    async tonight() {
      const j = COLLECTIONS[0];
      return wait({
        poem: summary(POEMS[0]),
        reason: 'A poem about loving a place for the person who lived there. Short, and easy to hear aloud.',
        journeyStep: { slug: j.slug, stepEn: j.stepEn, index: 3, of: j.poemIds.length, titleEn: j.titleEn },
      });
    },
    journeys: async () => wait(COLLECTIONS.filter((c) => c.kind === 'journey')),
  },
  collections: {
    all: async (kind) => wait(COLLECTIONS.filter((c) => !kind || c.kind === kind)),
    async get(slug) {
      const c = COLLECTIONS.find((x) => x.slug === slug);
      if (!c) throw new NotFoundError('collection');
      return wait(c);
    },
    progress: async () => wait(readJSON<Progress[]>(K.progress, [{ slug: 'your-first-seven', position: 2, saved: true }]), 20),
    async setProgress(p) {
      const all = readJSON<Progress[]>(K.progress, [{ slug: 'your-first-seven', position: 2, saved: true }]).filter((x) => x.slug !== p.slug);
      writeJSON(K.progress, [p, ...all]);
    },
  },
  // Stands in for the account's server: another device's place is a record here, and nothing is shared when signed out.
  places: {
    async get() {
      return wait(readJSON(K.account, { signedIn: false }).signedIn ? readJSON<SyncedPlace[]>(K.readingPlace, []) : [], 10);
    },
    async set(tab, place) {
      if (!readJSON(K.account, { signedIn: false }).signedIn) return;
      writeJSON(K.readingPlace, [{ ...place, tab }, ...readJSON<SyncedPlace[]>(K.readingPlace, []).filter((x) => x.tab !== tab)]);
    },
  },
  search: {
    async search(q) {
      const n = normalizeArabic(q);
      const nl = q.toLowerCase().trim();
      const poets = POETS.filter((p) => p.nameEn.toLowerCase().includes(nl) || normalizeArabic(p.nameAr).includes(n));
      const poems = POEMS.filter((p) => p.titleEn.toLowerCase().includes(nl) || normalizeArabic(p.titleAr).includes(n)).map(summary);
      const lines = POEMS.flatMap((p) => p.lines.map((l, i) => ({ p, l, i })))
        .filter(({ l }) => n && (normalizeArabic(l.ar).includes(n) || l.en.toLowerCase().includes(nl)))
        .map(({ p, l, i }) => ({ poem: summary(p), line: stripMarks(l.ar), lineIndex: i }));
      const collections = COLLECTIONS.filter((c) => c.titleEn.toLowerCase().includes(nl));
      const empty = !poets.length && !poems.length && !lines.length && !collections.length;
      return wait({ poets, poems, lines, collections, nearest: empty ? { poets: POETS.slice(0, 3), feelings: FEELINGS.slice(0, 3) } : undefined }, 120);
    },
  },
  share: {
    cardUrl: () => null,
    link: (poem) => `https://bilaraby.app/p/${poem.slug}`,
  },
};
