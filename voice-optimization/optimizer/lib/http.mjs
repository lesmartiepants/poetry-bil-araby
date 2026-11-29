// POST helper (same shape as tts-reproduce.mjs post()) with budget accounting, key redaction and
// exponential backoff on 429 / 5xx.
import { spend } from './budget.mjs';
import { redact, log } from './redact.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function post(url, body, model, run, { retries = 3, baseMs = 5000 } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  for (let attempt = 0; ; attempt += 1) {
    spend(model, run);
    const t0 = Date.now();
    let status;
    let json;
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      status = r.status;
      const text = await r.text();
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: redact(text).slice(0, 200) };
      }
    } catch (e) {
      status = 0;
      json = { error: { message: redact(e.message) } };
    }
    if ((status === 429 || status >= 500 || status === 0) && attempt < retries) {
      const wait = baseMs * 2 ** attempt;
      log(`  ${status}, backing off ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    return { status, json, latencyMs: Date.now() - t0 };
  }
}
