import { describe, expect, it, vi } from 'vitest';
import { registerRedesign2 } from '../../server/redesign2.js';

const meaning = 'The speaker remembers a loaf of bread.';
const arabicBio = 'محمود درويش شاعر فلسطيني.';
const englishBio = 'Mahmoud Darwish was a Palestinian poet.';
const reviewedNote = 'Marcel Khalife set this poem, إلى أمي, to music.';

function harness({ bioEn = englishBio, cached, legacyMeaning = meaning } = {}) {
  const routes = new Map();
  const gemini = vi.fn().mockResolvedValue({ meaning });
  const pool = {
    query: vi.fn(async (sql, args) => {
      if (sql.includes('FROM poem_ai_text a')) {
        return { rows: cached ? [{ payload: cached, bio_en: bioEn }] : [] };
      }
      if (sql.includes('p.cached_explanation, po.bio_en')) {
        return {
          rows: [
            {
              arabic: 'سطر أول * سطر ثان',
              cached_explanation: legacyMeaning,
              poet_bio: arabicBio,
              cached_author_bio: 'An older author bio.',
              bio_en: bioEn,
              poet_en: 'Mahmoud Darwish',
            },
          ],
        };
      }
      if (sql.includes('FROM poets po LEFT JOIN eras')) {
        return { rows: [{ name_ar: 'محمود درويش', bio: arabicBio, bio_en: bioEn }] };
      }
      if (sql.includes('INSERT INTO poem_ai_text')) {
        cached = structuredClone(args[3]);
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    }),
  };
  registerRedesign2(
    { get: (path, handler) => routes.set(path, handler) },
    {
      pool,
      log: { error: vi.fn() },
      contentExpr: () => 'p.content',
      servingFilters: () => '',
      gemini,
    }
  );

  async function request(path, params, query = {}) {
    let body;
    const res = { json: (value) => (body = value), status: () => res };
    await routes.get(path)({ params, query }, res);
    return body;
  }
  return {
    explain: () => request('/api/v2/poems/:id/ai', { id: '85954' }, { kind: 'explanation' }),
    profile: () => request('/api/v2/poets/:slug', { slug: 'mahmoud-darwish' }),
    editBio: (bio) => {
      bioEn = bio;
    },
    cached: () => cached,
    gemini,
  };
}

describe('English poet biographies', () => {
  it('serves the English bio on the poet page and leaves an empty bio when English copy is missing', async () => {
    const app = harness();
    expect(await app.profile()).toMatchObject({ nameAr: 'محمود درويش', bio: englishBio });
    app.editBio(null);
    expect(await app.profile()).toMatchObject({ bio: '' });
  });

  it('preserves a cached English note even when it quotes an Arabic title', async () => {
    const app = harness({ cached: { meaning, poet: reviewedNote } });
    expect(await app.explain()).toEqual({ meaning, poet: reviewedNote, cached: true });
    expect(app.gemini).not.toHaveBeenCalled();
  });

  it('replaces a copied Arabic note with current English without changing cached Meaning', async () => {
    const app = harness({ cached: { meaning, poet: arabicBio } });
    expect(await app.explain()).toEqual({ meaning, poet: englishBio, cached: true });
    app.editBio('Revised English profile.');
    expect(await app.explain()).toEqual({
      meaning,
      poet: 'Revised English profile.',
      cached: true,
    });
    expect(app.cached()).toEqual({ meaning, poet: arabicBio });
  });

  it('uses the English profile with an older Meaning and only caches Meaning', async () => {
    const app = harness();
    expect(await app.explain()).toEqual({ meaning, poet: englishBio });
    expect(app.cached()).toEqual({ meaning });
    expect(app.gemini).not.toHaveBeenCalled();
    app.editBio('Revised English profile.');
    expect(await app.explain()).toEqual({
      meaning,
      poet: 'Revised English profile.',
      cached: true,
    });
  });

  it('can generate Meaning when needed and leaves the Poet note empty without English copy', async () => {
    const app = harness({ bioEn: null, legacyMeaning: null });
    expect(await app.explain()).toEqual({ meaning, poet: '' });
    expect(app.cached()).toEqual({ meaning });
    expect(app.gemini).toHaveBeenCalledOnce();
  });
});
