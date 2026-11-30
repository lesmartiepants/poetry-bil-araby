import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import request from 'supertest';

// Mock pg module before importing server
const mockPool = {
  query: vi.fn(),
  end: vi.fn(),
};

vi.mock('pg', () => {
  return {
    default: {
      Pool: class MockPool {
        constructor() {
          return mockPool;
        }
      },
    },
    Pool: class MockPool {
      constructor() {
        return mockPool;
      }
    },
  };
});

// Import after mocking
const { app, pool, __test } = await import('../../server.js');

// Save and clear API_SECRET_KEY so auth middleware is bypassed by default in tests
const savedApiSecretKey = process.env.API_SECRET_KEY;
delete process.env.API_SECRET_KEY;

describe('Backend API Server', () => {
  beforeEach(() => {
    // Reset all mock state and ensure auth is bypassed by default
    mockPool.query.mockReset();
    delete process.env.API_SECRET_KEY;
  });

  afterAll(() => {
    // Clean up pool connection
    mockPool.end();
  });

  describe('GET /api/health', () => {
    it('should return lightweight health status without DB query', async () => {
      const response = await request(app)
        .get('/api/health')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toHaveProperty('status', 'ok');
      expect(response.body).toHaveProperty('uptime');
      expect(typeof response.body.uptime).toBe('number');
      // Lightweight endpoint should NOT have database fields
      expect(response.body).not.toHaveProperty('database');
      expect(response.body).not.toHaveProperty('totalPoems');
      expect(response.body).not.toHaveProperty('servedPoems');
      // Should not trigger any DB queries
      expect(mockPool.query).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/health/full', () => {
    it('should return full health status when database is connected', async () => {
      // Mock successful database queries (total + served count)
      mockPool.query.mockResolvedValueOnce({
        rows: [{ count: '42' }],
      });
      mockPool.query.mockResolvedValueOnce({
        rows: [{ count: '30' }],
      });

      const response = await request(app)
        .get('/api/health/full')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toHaveProperty('status', 'ok');
      expect(response.body).toHaveProperty('database', 'connected');
      expect(response.body).toHaveProperty('totalPoems', 42);
      expect(response.body).toHaveProperty('servedPoems', 30);
      expect(response.body).toHaveProperty('uptime');

      expect(mockPool.query).toHaveBeenCalledWith('SELECT COUNT(*) FROM poems');
    });

    it('should return error status when database query fails', async () => {
      // Mock database error
      mockPool.query.mockRejectedValueOnce(new Error('Database connection failed'));

      const response = await request(app)
        .get('/api/health/full')
        .expect('Content-Type', /json/)
        .expect(500);

      expect(response.body).toEqual({
        status: 'error',
        database: 'disconnected',
        message: 'Database connection failed',
      });
    });

    it('should handle database timeout gracefully', async () => {
      // Mock database timeout
      mockPool.query.mockRejectedValueOnce(new Error('Connection timeout'));

      const response = await request(app).get('/api/health/full').expect(500);

      expect(response.body.status).toBe('error');
      expect(response.body.database).toBe('disconnected');
      expect(response.body.message).toContain('timeout');
    });
  });

  describe('GET /api/poems/random', () => {
    const mockPoem = {
      id: 123,
      title: 'قصيدة الحب',
      arabic: 'بيت أول*بيت ثاني*بيت ثالث',
      poet: 'نزار قباني',
      theme: 'رومانسي',
    };

    it('should return a random poem without poet filter', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [mockPoem],
      });

      const response = await request(app)
        .get('/api/poems/random')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toEqual({
        id: 123,
        poet: 'نزار قباني',
        poetArabic: 'نزار قباني',
        title: 'قصيدة الحب',
        titleArabic: 'قصيدة الحب',
        arabic: 'بيت أول*بيت ثاني*بيت ثالث',
        english: '',
        tags: ['رومانسي'],
      });

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining('ORDER BY RANDOM() LIMIT 1'),
        []
      );
    });

    it('should return a random poem filtered by poet', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [mockPoem],
      });

      const response = await request(app)
        .get('/api/poems/random?poet=نزار قباني')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body.poet).toBe('نزار قباني');

      expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('WHERE po.name = $1'), [
        'نزار قباني',
      ]);
    });

    it.each([['نزار قباني'], ['محمود درويش'], ['المتنبي'], ['عنترة بن شداد'], ['ابن عربي']])(
      'should filter by Arabic poet name "%s"',
      async (arabicName) => {
        mockPool.query.mockResolvedValueOnce({
          rows: [{ ...mockPoem, poet: arabicName }],
        });

        const response = await request(app)
          .get(`/api/poems/random?poet=${encodeURIComponent(arabicName)}`)
          .expect('Content-Type', /json/)
          .expect(200);

        expect(response.body.poet).toBe(arabicName);
        expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('WHERE po.name = $1'), [
          arabicName,
        ]);
      }
    );

    it('should not filter by poet when poet is "All"', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [mockPoem],
      });

      const response = await request(app).get('/api/poems/random?poet=All').expect(200);

      // Should not filter by poet name (no po.name = $1), but serving filters may still apply
      expect(pool.query).toHaveBeenCalledWith(expect.not.stringContaining('po.name ='), []);
    });

    it('should return 404 when no poems found', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [],
      });

      const response = await request(app)
        .get('/api/poems/random')
        .expect('Content-Type', /json/)
        .expect(404);

      expect(response.body).toEqual({ error: 'No poems found' });
    });

    it('should handle database errors gracefully', async () => {
      mockPool.query.mockRejectedValueOnce(new Error('Query failed'));

      const response = await request(app)
        .get('/api/poems/random')
        .expect('Content-Type', /json/)
        .expect(500);

      expect(response.body).toEqual({ error: 'Internal server error' });
    });

    it('should handle Arabic text encoding correctly', async () => {
      const arabicPoem = {
        id: 1,
        title: 'الحُبّ والحياة',
        arabic: 'يا حبيبي*أنت نور عيني',
        poet: 'محمود درويش',
        theme: 'حب',
      };

      mockPool.query.mockResolvedValueOnce({
        rows: [arabicPoem],
      });

      const response = await request(app).get('/api/poems/random').expect(200);

      expect(response.body.arabic).toBe('يا حبيبي*أنت نور عيني');
      expect(response.body.poet).toBe('محمود درويش');
    });
  });

  describe('GET /api/poems/by-poet/:poet', () => {
    const mockPoems = [
      {
        id: 1,
        title: 'قصيدة 1',
        arabic: 'بيت 1',
        poet: 'نزار قباني',
        theme: 'رومانسي',
      },
      {
        id: 2,
        title: 'قصيدة 2',
        arabic: 'بيت 2',
        poet: 'نزار قباني',
        theme: 'وطني',
      },
    ];

    it('should return poems by specified poet', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoems,
      });

      const response = await request(app)
        .get('/api/poems/by-poet/نزار قباني')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toHaveLength(2);
      expect(response.body[0].poet).toBe('نزار قباني');
      expect(response.body[1].poet).toBe('نزار قباني');

      expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('WHERE po.name = $1'), [
        'نزار قباني',
        10,
        0,
      ]);
    });

    it('should support pagination with limit and offset', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoems.slice(0, 1),
      });

      const response = await request(app)
        .get('/api/poems/by-poet/نزار قباني?limit=5&offset=10')
        .expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.any(String), ['نزار قباني', 5, 10]);
    });

    it('should use default pagination values when not specified', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoems,
      });

      await request(app).get('/api/poems/by-poet/محمود درويش').expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.any(String), ['محمود درويش', 10, 0]);
    });

    it('should return empty array when poet has no poems', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [],
      });

      const response = await request(app).get('/api/poems/by-poet/Unknown Poet').expect(200);

      expect(response.body).toEqual([]);
    });

    it('should handle database errors', async () => {
      mockPool.query.mockRejectedValueOnce(new Error('Database error'));

      const response = await request(app).get('/api/poems/by-poet/نزار قباني').expect(500);

      expect(response.body).toEqual({ error: 'Internal server error' });
    });

    it('should handle URL encoded poet names', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoems,
      });

      await request(app)
        .get('/api/poems/by-poet/%D9%86%D8%B2%D8%A7%D8%B1%20%D9%82%D8%A8%D8%A7%D9%86%D9%8A')
        .expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.any(String), ['نزار قباني', 10, 0]);
    });
  });

  describe('GET /api/poets', () => {
    const mockPoets = [
      { name: 'نزار قباني', poem_count: '150' },
      { name: 'محمود درويش', poem_count: '120' },
      { name: 'أحمد شوقي', poem_count: '100' },
    ];

    it('should return list of poets with poem counts', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoets,
      });

      const response = await request(app)
        .get('/api/poets')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toEqual(mockPoets);
      expect(response.body).toHaveLength(3);

      expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('GROUP BY po.name'));
    });

    it('should return poets ordered by poem count descending', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoets,
      });

      const response = await request(app).get('/api/poets').expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('ORDER BY poem_count DESC'));
    });

    it('should limit results to 50 poets', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoets,
      });

      await request(app).get('/api/poets').expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('LIMIT 50'));
    });

    it('should only return poets with poems', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockPoets,
      });

      await request(app).get('/api/poets').expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('HAVING COUNT(p.id) > 0'));
    });

    it('should return empty array when no poets found', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [],
      });

      const response = await request(app).get('/api/poets').expect(200);

      expect(response.body).toEqual([]);
    });

    it('should handle database errors', async () => {
      mockPool.query.mockRejectedValueOnce(new Error('Query error'));

      const response = await request(app).get('/api/poets').expect(500);

      expect(response.body).toEqual({ error: 'Internal server error' });
    });
  });

  describe('GET /api/poems/search', () => {
    const mockSearchResults = [
      {
        id: 1,
        title: 'قصيدة الحب',
        arabic: 'الحب الكبير',
        poet: 'نزار قباني',
        theme: 'رومانسي',
      },
      {
        id: 2,
        title: 'أحبك',
        arabic: 'أحبك يا حبيبتي',
        poet: 'محمود درويش',
        theme: 'حب',
      },
    ];

    it('should search poems by query string', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockSearchResults,
      });

      const response = await request(app)
        .get('/api/poems/search?q=حب')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toHaveLength(2);
      expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('ILIKE $1'), ['%حب%', 10]);
    });

    it('should return 400 when search query is missing', async () => {
      const response = await request(app)
        .get('/api/poems/search')
        .expect('Content-Type', /json/)
        .expect(400);

      expect(response.body.error).toBe('Invalid request parameters');
    });

    it('should support custom limit parameter', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockSearchResults.slice(0, 1),
      });

      await request(app).get('/api/poems/search?q=test&limit=5').expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.any(String), ['%test%', 5]);
    });

    it('should use default limit when not specified', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockSearchResults,
      });

      await request(app).get('/api/poems/search?q=حب').expect(200);

      expect(pool.query).toHaveBeenCalledWith(expect.any(String), ['%حب%', 10]);
    });

    it('should search in title, content, and poet name', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: mockSearchResults,
      });

      await request(app).get('/api/poems/search?q=نزار').expect(200);

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining('p.title ILIKE $1 OR p.content ILIKE $1 OR po.name ILIKE $1'),
        expect.any(Array)
      );
    });

    it('should return empty array when no results found', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [],
      });

      const response = await request(app).get('/api/poems/search?q=nonexistent').expect(200);

      expect(response.body).toEqual([]);
    });

    it('should handle special characters in search query', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [],
      });

      // URL encoding will strip some characters like # @ !
      // Test with a character that survives URL encoding
      await request(app).get('/api/poems/search?q=%$').expect(200);

      expect(mockPool.query).toHaveBeenCalledWith(expect.any(String), ['%%$%', 10]);
    });

    it('should handle database errors', async () => {
      mockPool.query.mockRejectedValueOnce(new Error('Search error'));

      const response = await request(app).get('/api/poems/search?q=test').expect(500);

      expect(response.body).toEqual({ error: 'Internal server error' });
    });

    it('should format search results correctly', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [mockSearchResults[0]],
      });

      const response = await request(app).get('/api/poems/search?q=test').expect(200);

      expect(response.body[0]).toEqual({
        id: 1,
        poet: 'نزار قباني',
        poetArabic: 'نزار قباني',
        title: 'قصيدة الحب',
        titleArabic: 'قصيدة الحب',
        arabic: 'الحب الكبير',
        english: '',
        tags: ['رومانسي'],
      });
    });
  });

  describe('Security Headers', () => {
    it('should include helmet security headers', async () => {
      const response = await request(app).get('/api/health').expect(200);
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers).not.toHaveProperty('x-powered-by');
    });
  });

  describe('CORS Configuration', () => {
    it('should allow cross-origin requests from allowed origins', async () => {
      const response = await request(app)
        .get('/api/health')
        .set('Origin', 'http://localhost:5173')
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    });
  });

  describe('Error Handling', () => {
    it('should return 404 for undefined routes', async () => {
      const response = await request(app).get('/api/nonexistent').expect(404);

      expect(response.status).toBe(404);
    });

    it('should handle JSON parsing errors gracefully', async () => {
      const response = await request(app)
        .post('/api/poems/random')
        .send('invalid json')
        .set('Content-Type', 'application/json')
        .expect(400);

      expect(response.status).toBe(400);
    });
  });

  describe('Response Format Validation', () => {
    it('should always include required poem fields in random endpoint', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            title: 'Test',
            arabic: 'Test content',
            poet: 'Test Poet',
            theme: 'Test Theme',
          },
        ],
      });

      const response = await request(app).get('/api/poems/random').expect(200);

      expect(response.body).toHaveProperty('id');
      expect(response.body).toHaveProperty('poet');
      expect(response.body).toHaveProperty('poetArabic');
      expect(response.body).toHaveProperty('title');
      expect(response.body).toHaveProperty('titleArabic');
      expect(response.body).toHaveProperty('arabic');
      expect(response.body).toHaveProperty('english');
      expect(response.body).toHaveProperty('tags');
    });

    it('should format tags as array', async () => {
      mockPool.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            title: 'Test',
            arabic: 'Test',
            poet: 'Test',
            theme: 'رومانسي',
          },
        ],
      });

      const response = await request(app).get('/api/poems/random').expect(200);

      expect(Array.isArray(response.body.tags)).toBe(true);
      expect(response.body.tags).toContain('رومانسي');
    });
  });

  describe('AI Proxy Endpoints', () => {
    describe('GET /api/ai/models', () => {
      (process.env.GEMINI_API_KEY ? it.skip : it)(
        'should return 503 when no API key configured',
        async () => {
          // GEMINI_API_KEY is empty at module load time in test environment
          const response = await request(app).get('/api/ai/models').expect(503);

          expect(response.body.error).toContain('unavailable');
        }
      );
    });

    describe('POST /api/ai/:model/:action', () => {
      it('should return 400 for invalid action', async () => {
        const response = await request(app)
          .post('/api/ai/gemini-2.0-flash/invalidAction')
          .send({ contents: [] })
          .expect(400);

        expect(response.body.error).toBe('Invalid action');
      });

      it('should return 400 for invalid model name (path traversal)', async () => {
        const response = await request(app)
          .post('/api/ai/../../etc/passwd/generateContent')
          .send({ contents: [] });

        // Express may resolve path traversal differently, but the model
        // name should fail validation regardless of how it arrives
        expect([400, 404]).toContain(response.status);
      });

      it('should return 400 for model name not matching gemini pattern', async () => {
        const response = await request(app)
          .post('/api/ai/gpt-4/generateContent')
          .send({ contents: [] })
          .expect(400);

        expect(response.body.error).toBe('Invalid model name');
      });

      (process.env.GEMINI_API_KEY ? it.skip : it)(
        'should return 503 when no API key configured',
        async () => {
          // GEMINI_API_KEY is empty at module load time in test environment
          const response = await request(app)
            .post('/api/ai/gemini-2.0-flash/generateContent')
            .send({ contents: [] })
            .expect(503);

          expect(response.body.error).toContain('unavailable');
        }
      );

      it('should accept valid gemini model names', async () => {
        // With no API key in test env, valid model names still return 503 (not 400)
        const response = await request(app)
          .post('/api/ai/gemini-2.0-flash/generateContent')
          .send({ contents: [] });

        // Should not be 400 (validation error) - the model name is valid
        expect(response.status).not.toBe(400);
      });
    });

    describe('POST /api/ai/live-tts', () => {
      it('should return 503 when no API key configured', async () => {
        const response = await request(app)
          .post('/api/ai/live-tts')
          .send({ text: 'مرحبا' })
          .expect(503);

        expect(response.body.error).toContain('unavailable');
      });

      it('should return 400 when text field is missing', async () => {
        const response = await request(app).post('/api/ai/live-tts').send({}).expect(400);

        expect(response.body.error).toContain('text');
      });

      it('should return 400 when text field is empty', async () => {
        const response = await request(app)
          .post('/api/ai/live-tts')
          .send({ text: '   ' })
          .expect(400);

        expect(response.body.error).toContain('text');
      });

      it('should return 400 when text is not a string', async () => {
        const response = await request(app).post('/api/ai/live-tts').send({ text: 42 }).expect(400);

        expect(response.body.error).toContain('text');
      });
    });
  });

  describe('Input Validation', () => {
    it('should reject search with query over 200 chars', async () => {
      const longQuery = 'a'.repeat(201);
      const response = await request(app).get(`/api/poems/search?q=${longQuery}`).expect(400);
      expect(response.body.error).toBe('Invalid request parameters');
    });

    it('should reject invalid limit parameter', async () => {
      const response = await request(app).get('/api/poems/search?q=test&limit=999').expect(400);
      expect(response.body.error).toBe('Invalid request parameters');
    });

    it('should reject negative offset', async () => {
      const response = await request(app).get('/api/poems/by-poet/test?offset=-1').expect(400);
      expect(response.body.error).toBe('Invalid request parameters');
    });
  });

  describe('API Key Authentication', () => {
    it('should allow write requests when API_SECRET_KEY is not configured', async () => {
      // When no API_SECRET_KEY is set, auth is bypassed and the handler is reached.
      // designTablesExist() check fails, returning 503 — confirming auth was bypassed.
      mockPool.query.mockRejectedValueOnce(new Error('relation "design_items" does not exist'));

      const response = await request(app).post('/api/design-review/sessions').send({});

      // Any non-401 status confirms auth was bypassed (503 = tables don't exist, which is fine)
      expect(response.status).not.toBe(401);
    });

    describe('when API_SECRET_KEY is configured', () => {
      const ORIGINAL_ENV = process.env.API_SECRET_KEY;

      beforeEach(() => {
        process.env.API_SECRET_KEY = 'test-secret-key-12345';
      });

      afterEach(() => {
        if (ORIGINAL_ENV === undefined) {
          delete process.env.API_SECRET_KEY;
        } else {
          process.env.API_SECRET_KEY = ORIGINAL_ENV;
        }
      });

      it('should accept write requests with correct API key', async () => {
        mockPool.query.mockRejectedValueOnce(
          new Error('relation "design_review_sessions" does not exist')
        );

        const response = await request(app)
          .post('/api/design-review/sessions')
          .set('X-API-Key', 'test-secret-key-12345')
          .send({});

        // Should NOT be 401 — auth passed, reached the handler
        expect(response.status).not.toBe(401);
      });

      it('should return 401 with incorrect API key', async () => {
        const response = await request(app)
          .post('/api/design-review/sessions')
          .set('X-API-Key', 'wrong-key')
          .send({})
          .expect(401);

        expect(response.body.error).toContain('Unauthorized');
      });

      it('should return 401 with no API key header', async () => {
        const response = await request(app)
          .post('/api/design-review/sessions')
          .send({})
          .expect(401);

        expect(response.body.error).toContain('Unauthorized');
      });

      it('should not require API key for read endpoints', async () => {
        mockPool.query.mockResolvedValueOnce({ rows: [{ count: '42' }] });
        mockPool.query.mockResolvedValueOnce({ rows: [{ count: '30' }] });

        const response = await request(app).get('/api/health').expect(200);

        expect(response.body.status).toBe('ok');
      });
    });
  });

  describe('Keep-Alive Mechanism', () => {
    it('should have full health endpoint that returns totalPoems and servedPoems for keep-alive pings', async () => {
      // Mock successful database queries (total + served count)
      mockPool.query.mockResolvedValueOnce({
        rows: [{ count: '84329' }],
      });
      mockPool.query.mockResolvedValueOnce({
        rows: [{ count: '4767' }],
      });

      const response = await request(app)
        .get('/api/health/full')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toHaveProperty('status', 'ok');
      expect(response.body).toHaveProperty('database', 'connected');
      expect(response.body).toHaveProperty('totalPoems');
      expect(response.body.totalPoems).toBe(84329);
      expect(response.body).toHaveProperty('servedPoems');
      expect(response.body.servedPoems).toBe(4767);
    });

    it('should respond quickly to lightweight health checks (< 100ms)', async () => {
      const startTime = Date.now();
      await request(app).get('/api/health').expect(200);
      const duration = Date.now() - startTime;

      // Lightweight health check should be very fast (no DB query)
      expect(duration).toBeLessThan(100);
    });
  });

  // The categorization layer is gated behind a startup table-detection
  // (hasCategorization). In the test environment the migration hasn't run, so
  // these endpoints must degrade gracefully WITHOUT touching the DB.
  describe('GET /api/categories', () => {
    it('should return an empty dimensions list when categorization is unavailable', async () => {
      const response = await request(app)
        .get('/api/categories')
        .expect('Content-Type', /json/)
        .expect(200);

      // Empty payload carries every key the populated one does (families added
      // in v2, distributions for the derived era/difficulty bands) so clients
      // can render an empty state without null-checking each branch. Still no
      // DB touch.
      expect(response.body).toEqual({
        dimensions: [],
        families: [],
        distributions: { eras: [], accessibility: [] },
      });
      expect(mockPool.query).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/poems/by-category', () => {
    it('should return an empty array when categorization is unavailable', async () => {
      const response = await request(app)
        .get('/api/poems/by-category?mood=melancholy&topic=exile-longing')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(response.body).toEqual([]);
      expect(mockPool.query).not.toHaveBeenCalled();
    });

    it('should not be shadowed by the /api/poems/:id route', async () => {
      // ':id' has an isInt validator; if by-category were shadowed we'd get a 400.
      await request(app).get('/api/poems/by-category').expect(200);
    });
  });

  // Enabled path: the migration has run. We drive the module's categorization
  // state directly (checkCategorizationSupport's real init callback never fires
  // under the mocked pool). Every test resets the state back to disabled so the
  // contract tests above remain valid regardless of ordering.
  describe('Categorization enabled path', () => {
    afterEach(() => {
      __test.setCategorizationState(false, []);
      mockPool.query.mockReset();
    });

    describe('GET /api/categories (enabled)', () => {
      it('returns dimensions AND families with bilingual labels + counts', async () => {
        __test.setCategorizationState(true, ['mood', 'topic', 'motif']);

        // 1st query: dimensions+values (grouped by dimension in the handler)
        mockPool.query.mockResolvedValueOnce({
          rows: [
            {
              dimension: 'mood',
              dimension_ar: 'المزاج',
              dimension_en: 'Mood',
              cardinality: 'multi',
              value: 'melancholy',
              label_ar: 'حزن',
              label_en: 'Melancholy',
              poem_count: '12',
            },
            {
              dimension: 'topic',
              dimension_ar: 'الموضوع',
              dimension_en: 'Topic',
              cardinality: 'multi',
              value: 'love',
              label_ar: 'الحب',
              label_en: 'Love',
              poem_count: '30',
            },
          ],
        });
        // 2nd query: families with member values + cross-dimension poem_count
        mockPool.query.mockResolvedValueOnce({
          rows: [
            {
              family: 'grief-loss',
              family_ar: 'الأسى والفقد',
              family_en: 'Grief & Loss',
              family_sort: 1,
              dim: 'mood',
              value: 'melancholy',
              label_ar: 'حزن',
              label_en: 'Melancholy',
              poem_count: '12',
            },
            {
              family: 'grief-loss',
              family_ar: 'الأسى والفقد',
              family_en: 'Grief & Loss',
              family_sort: 1,
              dim: 'motif',
              value: 'tears',
              label_ar: 'الدموع',
              label_en: 'Tears',
              poem_count: '12',
            },
          ],
        });
        // 3rd + 4th queries: the raw histograms the client cuts era and
        // difficulty bands from. They run in parallel via Promise.all, so the
        // order they resolve in is fixed by the array, not by mock order.
        mockPool.query.mockResolvedValueOnce({
          rows: [
            { era_id: 5, era_name: 'جاهلي', century: 6, poem_count: 86 },
            { era_id: 3, era_name: 'متأخر', century: null, poem_count: 409 },
          ],
        });
        mockPool.query.mockResolvedValueOnce({
          rows: [
            { bucket: 3, poem_count: 197 },
            { bucket: 9, poem_count: 78 },
          ],
        });

        const response = await request(app)
          .get('/api/categories')
          .expect('Content-Type', /json/)
          .expect(200);

        // Dimensions unchanged (bilingual, grouped)
        expect(response.body.dimensions).toEqual([
          {
            key: 'mood',
            label_ar: 'المزاج',
            label_en: 'Mood',
            cardinality: 'multi',
            values: [
              { key: 'melancholy', label_ar: 'حزن', label_en: 'Melancholy', poem_count: 12 },
            ],
          },
          {
            key: 'topic',
            label_ar: 'الموضوع',
            label_en: 'Topic',
            cardinality: 'multi',
            values: [{ key: 'love', label_ar: 'الحب', label_en: 'Love', poem_count: 30 }],
          },
        ]);

        // Families: bilingual, cross-dimension members, DISTINCT poem_count
        expect(response.body.families).toEqual([
          {
            key: 'grief-loss',
            label_ar: 'الأسى والفقد',
            label_en: 'Grief & Loss',
            sort_order: 1,
            poem_count: 12,
            values: [
              { dim: 'mood', key: 'melancholy', label_ar: 'حزن', label_en: 'Melancholy' },
              { dim: 'motif', key: 'tears', label_ar: 'الدموع', label_en: 'Tears' },
            ],
          },
        ]);

        // Family SQL uses COUNT(DISTINCT poem_id) over any member value
        const familySql = mockPool.query.mock.calls[1][0];
        expect(familySql).toContain('COUNT(DISTINCT pc.poem_id)');
        expect(familySql).toContain('v.family_id = f.id');
      });

      it('publishes the raw era + accessibility histograms the bands are cut from', async () => {
        __test.setCategorizationState(true, ['mood', 'topic', 'motif']);
        // Routed by SQL rather than call order: the two histogram queries run
        // inside a Promise.all, so a positional mock chain is brittle here.
        mockPool.query.mockImplementation(async (sql) => {
          if (sql.includes('p.century')) {
            return {
              rows: [
                { era_id: 5, era_name: 'جاهلي', century: 6, poem_count: 86 },
                { era_id: 2, era_name: 'عباسي', century: 9, poem_count: 649 },
                { era_id: 3, era_name: 'متأخر', century: null, poem_count: 409 },
              ],
            };
          }
          if (sql.includes('width_bucket')) {
            return {
              rows: [
                { bucket: 3, poem_count: 197 },
                { bucket: 5, poem_count: 275 },
              ],
            };
          }
          return { rows: [] };
        });

        const response = await request(app).get('/api/categories').expect(200);

        // Era rows pass through verbatim, INCLUDING the null century — those are
        // the late/modern poems (~25% of the corpus), which get their own band
        // rather than being dropped.
        expect(response.body.distributions.eras).toEqual([
          { era_id: 5, era_name: 'جاهلي', century: 6, poem_count: 86 },
          { era_id: 2, era_name: 'عباسي', century: 9, poem_count: 649 },
          { era_id: 3, era_name: 'متأخر', century: null, poem_count: 409 },
        ]);

        // width_bucket is 1-indexed over 20 half-unit buckets on a 0-10 scale,
        // so bucket 3 is [1.0, 1.5).
        expect(response.body.distributions.accessibility).toEqual([
          { min: 1, max: 1.5, poem_count: 197 },
          { min: 2, max: 2.5, poem_count: 275 },
        ]);
      });
    });

    // The unscoped taxonomy is ~850ms of aggregates and is the first thing a
    // reader's browser asks for on /onboarding. These lock in that it is
    // computed once, that a scoped request rides on the same cached base, and
    // that the scoped cache cannot grow without bound.
    describe('GET /api/categories caching', () => {
      it('computes the unscoped payload once and serves later requests from cache', async () => {
        __test.setCategorizationState(true, ['mood']);
        mockPool.query.mockResolvedValue({ rows: [] });

        const first = await request(app).get('/api/categories').expect(200);
        const afterFirst = mockPool.query.mock.calls.length;
        expect(afterFirst).toBeGreaterThan(0);

        const second = await request(app).get('/api/categories').expect(200);

        // Not one extra query, and byte-for-byte the same answer.
        expect(mockPool.query.mock.calls.length).toBe(afterFirst);
        expect(second.body).toEqual(first.body);
      });

      it('reuses the cached base for a scoped request, querying only the scope', async () => {
        __test.setCategorizationState(true, ['mood']);
        mockPool.query.mockResolvedValue({ rows: [] });

        await request(app).get('/api/categories').expect(200);
        const afterBase = mockPool.query.mock.calls.length;

        await request(app).get('/api/categories?family=grief-loss').expect(200);
        const scopedCost = mockPool.query.mock.calls.length - afterBase;

        // Some queries for the scope block, but none of them the base
        // aggregates — those are the ones that join category_dimensions.
        expect(scopedCost).toBeGreaterThan(0);
        const scopedSql = mockPool.query.mock.calls.slice(afterBase).map((c) => c[0]);
        expect(scopedSql.some((s) => s.includes('FROM category_dimensions'))).toBe(false);
      });

      it('serves a repeated scoped request from the LRU without re-querying', async () => {
        __test.setCategorizationState(true, ['mood']);
        mockPool.query.mockResolvedValue({ rows: [] });

        await request(app).get('/api/categories?family=grief-loss').expect(200);
        const afterFirst = mockPool.query.mock.calls.length;
        await request(app).get('/api/categories?family=grief-loss').expect(200);

        expect(mockPool.query.mock.calls.length).toBe(afterFirst);
      });

      it('bounds the scoped cache, evicting least-recently-used first', () => {
        // Cascading counts make the scoped key space combinatorial, so the cap
        // is the property that keeps this from being a memory leak on a free
        // instance. Driven directly rather than over HTTP: 65 requests would
        // trip the rate limiter.
        const lru = __test.scopeCache;
        __test.resetCategoriesCache();

        for (let i = 0; i < lru.max; i += 1) lru.set(`k${i}`, { total: i });
        expect(lru.size()).toBe(lru.max);

        lru.get('k0'); // touch the oldest — it should now survive
        lru.set('overflow', { total: -1 });

        expect(lru.size()).toBe(lru.max);
        expect(lru.get('k0')).toEqual({ total: 0 });
        expect(lru.get('k1')).toBeUndefined(); // evicted instead
      });

      it('keys the scoped cache on the answers, not their order', () => {
        const lru = __test.scopeCache;
        expect(lru.key({ family: 'grief-loss', mood: 'melancholy' })).toBe(
          lru.key({ mood: 'melancholy', family: 'grief-loss' })
        );
      });

      it('lets browsers revalidate rather than refetch, and never caches the pre-migration shape', async () => {
        __test.setCategorizationState(true, ['mood']);
        mockPool.query.mockResolvedValue({ rows: [] });
        const enabled = await request(app).get('/api/categories').expect(200);
        expect(enabled.headers['cache-control']).toContain('stale-while-revalidate');
        expect(enabled.headers.etag).toBeTruthy();

        // Pre-migration the payload is a placeholder. A browser that cached it
        // would keep showing an empty picker after the migration finally ran.
        __test.setCategorizationState(false, []);
        const disabled = await request(app).get('/api/categories').expect(200);
        expect(disabled.headers['cache-control']).toBe('no-store');
      });
    });

    describe('GET /api/poems/by-category (enabled)', () => {
      const matchedRow = {
        id: 7,
        title: 'قصيدة',
        arabic: 'بيت',
        poet: 'نزار قباني',
        theme: 'حزن',
        mood_primary: 'melancholy',
        emotional_intensity: 80,
        accessibility_score: 4.2,
        accessibility_factors: {
          lexical: 4,
          syntax: 3,
          imagery_abstraction: 2,
          allusion: 2,
          narrativity: 2,
        },
        categories_json: { moods: ['melancholy'], confidences: { melancholy: 91 } },
        confidence: 91,
      };

      it('reads the dimension set from the DB (not hardcoded) and accepts a new dimension', async () => {
        // Drive the REAL startup detection with a mocked pool: table exists,
        // then a dimension list that includes a brand-new 'form' dimension.
        mockPool.query.mockResolvedValueOnce({ rows: [{ exists: 1 }] }).mockResolvedValueOnce({
          rows: [{ key: 'mood' }, { key: 'topic' }, { key: 'motif' }, { key: 'form' }],
        });
        await __test.checkCategorizationSupport();

        expect(__test.getCategorizationState().categorizationDimensions).toEqual([
          'mood',
          'topic',
          'motif',
          'form',
        ]);

        // A request using the brand-new dimension must filter with zero code change.
        mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });
        await request(app).get('/api/poems/by-category?form=qasida').expect(200);

        const [sql, params] = mockPool.query.mock.calls[2];
        expect(sql).toContain('cd.key = $1 AND cv.key = ANY($2)');
        expect(params[0]).toBe('form');
        expect(params[1]).toEqual(['qasida']);
      });

      describe('century bands', () => {
        // An era answer in onboarding is a contiguous span of centuries, not one
        // century, so by-category grew a range alongside the exact match.
        it('filters a contiguous century range and, by default, excludes undated poems', async () => {
          __test.setCategorizationState(true, ['mood']);
          mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });

          await request(app).get('/api/poems/by-category?centuryFrom=6&centuryTo=8').expect(200);

          const [sql, params] = mockPool.query.mock.calls[0];
          expect(sql).toContain('p.century >=');
          expect(sql).toContain('p.century <=');
          expect(sql).not.toContain('p.century IS NULL');
          expect(params).toContain(6);
          expect(params).toContain(8);
        });

        it('keeps undated poems eligible when asked', async () => {
          // ~25% of the corpus has a NULL century by construction: the late and
          // modern eras have no single representative century. Dropping them
          // from every dated band would hide a quarter of the library.
          __test.setCategorizationState(true, ['mood']);
          mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });

          await request(app)
            .get('/api/poems/by-category?centuryFrom=6&centuryTo=8&includeUndated=1')
            .expect(200);

          const [sql] = mockPool.query.mock.calls[0];
          expect(sql).toMatch(/OR p\.century IS NULL/);
        });

        it('selects only undated poems for the late/modern band', async () => {
          __test.setCategorizationState(true, ['mood']);
          mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });

          await request(app).get('/api/poems/by-category?undated=1').expect(200);

          const [sql] = mockPool.query.mock.calls[0];
          expect(sql).toContain('p.century IS NULL');
          expect(sql).not.toContain('p.century >=');
        });

        it('lets undated override a range rather than combining incoherently', async () => {
          __test.setCategorizationState(true, ['mood']);
          mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });

          await request(app)
            .get('/api/poems/by-category?undated=1&centuryFrom=6&centuryTo=8')
            .expect(200);

          const [sql] = mockPool.query.mock.calls[0];
          expect(sql).toContain('p.century IS NULL');
          expect(sql).not.toContain('p.century >=');
        });

        it('ignores a non-numeric range instead of erroring', async () => {
          __test.setCategorizationState(true, ['mood']);
          mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });

          await request(app).get('/api/poems/by-category?centuryFrom=abc').expect(200);

          const [sql] = mockPool.query.mock.calls[0];
          expect(sql).not.toContain('p.century >=');
        });
      });

      it('composes dimension + family + poet + era filters and returns confidence', async () => {
        __test.setCategorizationState(true, ['mood', 'topic', 'motif']);
        mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });

        const response = await request(app)
          .get(
            `/api/poems/by-category?mood=melancholy&family=grief-loss&poet=${encodeURIComponent(
              'نزار قباني'
            )}&era=2&limit=5`
          )
          .expect('Content-Type', /json/)
          .expect(200);

        const [sql, params] = mockPool.query.mock.calls[0];
        // Dimension EXISTS ($1 key, $2 value array)
        expect(sql).toContain('cd.key = $1 AND cv.key = ANY($2)');
        // Family EXISTS (cross-dimension via family_id)
        expect(sql).toContain('cf.key = $3');
        expect(sql).toContain('cv.family_id = cf.id');
        // Poet by name OR slug (mirrors by-poet)
        expect(sql).toContain('po.name = $4 OR po.slug = $4');
        // Era by numeric id
        expect(sql).toContain('po.era_id = $5');
        // Confidence summary in the SELECT
        expect(sql).toContain('MAX(pc.confidence)');
        expect(sql).toContain('ORDER BY RANDOM()');
        expect(sql).toContain('LIMIT $6');

        expect(params).toEqual(['mood', ['melancholy'], 'grief-loss', 'نزار قباني', 2, 5]);

        // Confidence + categories surfaced per poem
        expect(response.body).toHaveLength(1);
        expect(response.body[0]).toMatchObject({
          id: 7,
          moodPrimary: 'melancholy',
          emotionalIntensity: 80,
          accessibilityScore: 4.2,
          accessibilityFactors: {
            lexical: 4,
            syntax: 3,
            imagery_abstraction: 2,
            allusion: 2,
            narrativity: 2,
          },
          confidence: 91,
          categories: { moods: ['melancholy'], confidences: { melancholy: 91 } },
        });
      });

      it('resolves a non-numeric era via eras.name', async () => {
        __test.setCategorizationState(true, ['mood', 'topic', 'motif']);
        mockPool.query.mockResolvedValueOnce({ rows: [matchedRow] });

        await request(app)
          .get(`/api/poems/by-category?era=${encodeURIComponent('عباسي')}`)
          .expect(200);

        const [sql, params] = mockPool.query.mock.calls[0];
        expect(sql).toContain('po.era_id = (SELECT id FROM eras WHERE name = $1)');
        expect(params).toEqual(['عباسي', 10]); // era name, then default limit
      });
    });
  });
  // ── Curated feed on /api/poems/random ───────────────────────────────────────
  // The curated serve biases the random draw by taste profile (config/curation.json)
  // when ?curated=1 and the categorization layer is present, and degrades to plain
  // random otherwise. Downvote exclusion rides on the existing `exclude` param.
  describe('GET /api/poems/random (curated feed)', () => {
    const mockPoem = {
      id: 123,
      title: 'قصيدة الحب',
      arabic: 'بيت أول*بيت ثاني*بيت ثالث',
      poet: 'نزار قباني',
      theme: 'رومانسي',
    };

    afterEach(() => {
      __test.setCategorizationState(false, []);
      mockPool.query.mockReset();
    });

    it('rejects a non-boolean curated flag', async () => {
      await request(app).get('/api/poems/random?curated=banana').expect(400);
    });

    it('degrades to plain random when curated is on but the categorization layer is absent', async () => {
      // hasCategorization is false by default in this file.
      mockPool.query.mockResolvedValueOnce({ rows: [mockPoem] });

      await request(app).get('/api/poems/random?curated=1').expect(200);

      const [sql] = mockPool.query.mock.calls[0];
      expect(sql).toContain('ORDER BY RANDOM() LIMIT 1');
      expect(sql).not.toContain('LEFT JOIN LATERAL');
    });

    it('applies the taste-profile weighting when curated is on and categorization is available', async () => {
      __test.setCategorizationState(true, ['mood', 'topic', 'motif']);
      mockPool.query.mockResolvedValueOnce({ rows: [mockPoem] });

      await request(app).get('/api/poems/random?curated=1').expect(200);

      const [sql] = mockPool.query.mock.calls[0];
      expect(sql).toContain('LEFT JOIN LATERAL');
      expect(sql).toContain('POWER(RANDOM(), 1.0 /');
    });

    it('keeps the weighting in the fallback query when every excluded poem is exhausted', async () => {
      __test.setCategorizationState(true, ['mood', 'topic', 'motif']);
      // First query (with the exclude clause) returns nothing; the fallback fires.
      mockPool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [mockPoem] });

      await request(app).get('/api/poems/random?curated=1&exclude=1,2,3').expect(200);

      // The fallback is the second DB call and must keep the curation join/order.
      const [fallbackSql] = mockPool.query.mock.calls[1];
      expect(fallbackSql).toContain('LEFT JOIN LATERAL');
      expect(fallbackSql).toContain('POWER(RANDOM(), 1.0 /');
    });
  });

  // ── POST /api/poems/:id/rationale-translation ──────────────────────────────
  //
  // The classifier's rationale is Arabic-only on every row tagged before prompt
  // version distill-2. This route back-fills the English INTO THE POEM ROW, so
  // the property worth pinning is not "it translates" but "it translates once".
  describe('POST /api/poems/:id/rationale-translation', () => {
    const savedKey = process.env.GEMINI_API_KEY;

    beforeEach(() => {
      __test.setCategorizationState(true, ['mood', 'topic', 'motif']);
      delete process.env.GEMINI_API_KEY;
      vi.unstubAllGlobals();
    });

    afterAll(() => {
      if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = savedKey;
      vi.unstubAllGlobals();
    });

    const okGemini = (text) =>
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
      });

    it('serves an already-translated rationale without calling the model or writing', async () => {
      // THE POINT OF THE FEATURE. Reader two hits a row that reader one paid
      // for: no upstream call, and no second UPDATE.
      process.env.GEMINI_API_KEY = 'test-key';
      const fetchSpy = okGemini('should never be called');
      vi.stubGlobal('fetch', fetchSpy);

      mockPool.query.mockResolvedValueOnce({
        rows: [{ rationale: 'جملة عربية', rationale_en: 'An English sentence.' }],
      });

      const res = await request(app).post('/api/poems/42/rationale-translation').expect(200);

      expect(res.body).toEqual({ rationaleEn: 'An English sentence.', status: 'cached' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockPool.query).toHaveBeenCalledTimes(1); // the SELECT, and nothing else
    });

    it('translates once and persists into categories.rationale_en, guarded against a racing write', async () => {
      process.env.GEMINI_API_KEY = 'test-key';
      vi.stubGlobal('fetch', okGemini('  "Ascetic contemplation on death."  '));

      mockPool.query
        .mockResolvedValueOnce({ rows: [{ rationale: 'التأمل الزهدي', rationale_en: null }] })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await request(app).post('/api/poems/42/rationale-translation').expect(200);

      // Surrounding quotes and whitespace stripped — models add them despite
      // being told not to, and the panel renders this raw.
      expect(res.body).toEqual({
        rationaleEn: 'Ascetic contemplation on death.',
        status: 'translated',
      });

      const [sql, params] = mockPool.query.mock.calls[1];
      expect(sql).toContain('jsonb_set');
      expect(sql).toContain("'{rationale_en}'");
      // Merged into the existing JSONB, never replacing it.
      expect(sql).toContain('COALESCE(categories');
      // Whoever wrote first wins, including the classifier under distill-2.
      expect(sql).toContain("(categories->>'rationale_en') IS NULL");
      expect(params).toEqual(['Ascetic contemplation on death.', '42']);
    });

    it('503s without a GEMINI_API_KEY, and writes nothing', async () => {
      // VITE_GEMINI_API_KEY does not enable this route; the backend key does.
      mockPool.query.mockResolvedValueOnce({
        rows: [{ rationale: 'جملة عربية', rationale_en: null }],
      });

      await request(app).post('/api/poems/42/rationale-translation').expect(503);

      expect(mockPool.query).toHaveBeenCalledTimes(1);
    });

    it('502s on an upstream failure without persisting anything', async () => {
      process.env.GEMINI_API_KEY = 'test-key';
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));

      mockPool.query.mockResolvedValueOnce({
        rows: [{ rationale: 'جملة عربية', rationale_en: null }],
      });

      await request(app).post('/api/poems/42/rationale-translation').expect(502);

      // No half-written English. The Arabic stays the only rationale on the row.
      expect(mockPool.query).toHaveBeenCalledTimes(1);
    });

    it('reports no_rationale rather than erroring for a poem the classifier never explained', async () => {
      process.env.GEMINI_API_KEY = 'test-key';
      const fetchSpy = okGemini('nope');
      vi.stubGlobal('fetch', fetchSpy);

      mockPool.query.mockResolvedValueOnce({ rows: [{ rationale: null, rationale_en: null }] });

      const res = await request(app).post('/api/poems/42/rationale-translation').expect(200);

      expect(res.body).toEqual({ rationaleEn: null, status: 'no_rationale' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('404s for an unknown poem', async () => {
      process.env.GEMINI_API_KEY = 'test-key';
      mockPool.query.mockResolvedValueOnce({ rows: [] });
      await request(app).post('/api/poems/999999/rationale-translation').expect(404);
    });

    it('503s when the categorization layer is absent', async () => {
      __test.setCategorizationState(false, []);
      await request(app).post('/api/poems/42/rationale-translation').expect(503);
      expect(mockPool.query).not.toHaveBeenCalled();
    });
  });
});

describe('gloss cache healing', () => {
  it('treats a gloss without translation, rootMeaning or built as stale', async () => {
    const { glossComplete } = await import('../../server/redesign2.js');
    const full = {
      translation: 'gave up',
      rootMeaning: 'barking',
      built: 'x',
      family: [{ ar: 'a', en: 'b' }],
    };
    expect(glossComplete(full)).toBe(true);
    expect(glossComplete({ ...full, family: undefined })).toBe(false);
    expect(glossComplete({ translation: 'gave up' })).toBe(false);
    expect(glossComplete({ meaning: 'old' })).toBe(false);
    expect(glossComplete(null)).toBe(false);
  });
});
