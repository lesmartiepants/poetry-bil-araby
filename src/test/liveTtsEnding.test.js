import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

const sockets = vi.hoisted(() => []);
vi.mock('ws', async () => {
  const { EventEmitter } = await import('node:events');
  class FakeWS extends EventEmitter {
    constructor(url) {
      super();
      this.url = url;
      this.sent = [];
      this.closed = false;
      sockets.push(this);
    }
    send(m) {
      this.sent.push(JSON.parse(m));
    }
    close() {
      this.closed = true;
    }
  }
  return { default: FakeWS, WebSocket: FakeWS };
});
vi.mock('pg', () => {
  const pool = { query: vi.fn(), end: vi.fn() };
  return {
    default: {
      Pool: class {
        constructor() {
          return pool;
        }
      },
    },
    Pool: class {
      constructor() {
        return pool;
      }
    },
  };
});

process.env.GEMINI_API_KEY = 'test-key';
const { app } = await import('../../server.js');

const audio = (b64) => ({
  serverContent: {
    modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: b64 } }] },
  },
});
const emit = (ws, o) => ws.emit('message', Buffer.from(JSON.stringify(o)));

async function run(script) {
  sockets.length = 0;
  const p = request(app)
    .post('/api/ai/live-tts?stream=1')
    .send({ text: 'a\nb', voiceName: 'Orus' })
    .buffer(true)
    .parse((res, cb) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => cb(null, d));
    })
    .then((r) => r.body);
  await vi.waitFor(() => expect(sockets.length).toBe(1));
  const ws = sockets[0];
  ws.emit('open');
  emit(ws, { setupComplete: {} });
  await script(ws);
  const body = await p;
  return {
    ws,
    events: body
      .split('\n\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l.replace(/^data: /, ''))),
  };
}

describe('POST /api/ai/live-tts ending', () => {
  beforeEach(() => vi.stubEnv('TTS_FAKE', ''));
  afterEach(() => vi.unstubAllEnvs());

  it('uses the gemini-3.8-live model', async () => {
    const { ws } = await run(async (w) => {
      emit(w, audio('AAAA'));
      emit(w, { serverContent: { generationComplete: true } });
    });
    expect(ws.sent[0].setup.model).toBe('models/gemini-3.8-live');
  });

  it('ends on generationComplete, keeping trailing audio in the same message', async () => {
    const { ws, events } = await run(async (w) => {
      emit(w, audio('AAAA'));
      emit(w, { serverContent: { ...audio('BBBB').serverContent, generationComplete: true } });
    });
    const chunks = events.filter((e) => e.chunk);
    expect(chunks.map((e) => e.chunk)).toEqual(['AAAA', 'BBBB']);
    const done = events.find((e) => e.done);
    expect(done).toMatchObject({ done: true, chunks: 2, reason: 'complete' });
    expect(ws.closed).toBe(true);
  });

  it('still ends on turnComplete when generationComplete never comes', async () => {
    const { events } = await run(async (w) => {
      emit(w, audio('AAAA'));
      emit(w, { serverContent: { turnComplete: true } });
    });
    expect(events.find((e) => e.done)).toMatchObject({ chunks: 1, reason: 'complete' });
  });
});
