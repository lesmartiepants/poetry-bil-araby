// Cached Gemini caller for the selector work. Own hard-capped counter (default 400 for the whole project),
// disk cache keyed by sha256 of (model, body), 429/5xx backoff, usage log. Never prints the key.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const SEL_RUNS = process.env.SEL_RUNS || '/Users/siraj/github/poetry-bil-araby/voice-optimization/optimizer/runs/selector';
const CACHE = path.join(SEL_RUNS, 'cache');
const COUNTER = path.join(SEL_RUNS, 'calls.json');
const USAGE = path.join(SEL_RUNS, 'usage.jsonl');
export const HARD_CAP = Number(process.env.SEL_CAP) || 400;
fs.mkdirSync(CACHE, { recursive: true });
const API = 'https://generativelanguage.googleapis.com/v1beta';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function callsUsed() {
  try { return JSON.parse(fs.readFileSync(COUNTER, 'utf8')).n || 0; } catch { return 0; }
}
function bump() {
  const n = callsUsed() + 1;
  if (n > HARD_CAP) throw new Error(`selector call cap ${HARD_CAP} reached`);
  fs.writeFileSync(COUNTER, JSON.stringify({ n }));
}

export const b64 = (p) => fs.readFileSync(p).toString('base64');

/** body = {contents, generationConfig, systemInstruction?}. tag labels the usage log. Returns {text, json, cached}. */
export async function gx(model, body, tag = '') {
  const keyHash = crypto.createHash('sha256').update(model + JSON.stringify(body)).digest('hex').slice(0, 32);
  const cf = path.join(CACHE, `${keyHash}.json`);
  if (fs.existsSync(cf)) return { ...JSON.parse(fs.readFileSync(cf, 'utf8')), cached: true };
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  for (let attempt = 0; ; attempt += 1) {
    bump();
    let status = 0, json;
    try {
      const r = await fetch(`${API}/models/${model}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
      status = r.status;
      const t = await r.text();
      try { json = JSON.parse(t); } catch { json = { raw: t.slice(0, 200).replaceAll(key, '[REDACTED]') }; }
    } catch (e) { json = { error: { message: String(e.message).replaceAll(key, '[REDACTED]') } }; }
    if ((status === 429 || status >= 500 || status === 0) && attempt < 3) { await sleep(5000 * 2 ** attempt); continue; }
    const text = (json?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
    const out = { status, text, usage: json?.usageMetadata || null, finish: json?.candidates?.[0]?.finishReason || null, err: json?.error?.message || null };
    fs.appendFileSync(USAGE, JSON.stringify({ model, tag, status, usage: out.usage, t: new Date().toISOString() }) + '\n');
    if (status === 200 && text) fs.writeFileSync(cf, JSON.stringify(out));
    return { ...out, cached: false };
  }
}
