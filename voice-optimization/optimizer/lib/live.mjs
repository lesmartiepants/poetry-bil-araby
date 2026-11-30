// One Live API session (WebSocket), from tts-lab.mjs liveOnce(). The stream has no reliable
// turnComplete, so it ends on the idle timeout (25 s after the last audio chunk); that is
// deliberate and not "fixed" here. Errors are redacted: the key is in the connect URL.
import { redact } from './redact.mjs';
import { spend } from './budget.mjs';

// opts.endOnGenerationComplete: also end the take when generationComplete arrives (after a short grace so in-flight
// audio chunks still land). Default off, so the older rounds behave exactly as before.
export async function liveOnce(msgs, model, run, opts = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  spend(model, run);
  return new Promise((resolve) => {
    const t0 = Date.now();
    const chunks = [];
    const transcript = [];
    let firstChunkMs = null;
    let mime;
    let usage = null;
    let settled = false;
    let lastAudioAt = null;
    let sawTurnComplete = false;
    let sawGenerationComplete = false;
    let genGrace = null;
    const ws = new WebSocket(`${msgs.url}?key=${key}`);
    const finish = (reason, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(maxTimer);
      clearTimeout(idle);
      clearTimeout(genGrace);
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      resolve({
        reason,
        error: error ? redact(error) : undefined,
        pcm: Buffer.concat(chunks),
        mime,
        firstChunkMs,
        totalMs: Date.now() - t0,
        sawTurnComplete,
        sawGenerationComplete,
        lastAudioMs: lastAudioAt === null ? null : lastAudioAt - t0,
        msAfterLastAudio: lastAudioAt === null ? null : Date.now() - lastAudioAt,
        usage,
        transcript: transcript.join(''),
      });
    };
    const maxTimer = setTimeout(() => finish('max-duration'), 180000);
    let idle = setTimeout(() => finish('no-audio-20s'), 20000);
    ws.addEventListener('open', () => ws.send(JSON.stringify(msgs.setup)));
    ws.addEventListener('message', async (ev) => {
      try {
        const raw = typeof ev.data === 'string' ? ev.data : Buffer.from(await ev.data.arrayBuffer()).toString();
        const msg = JSON.parse(raw);
        if (msg.setupComplete !== undefined) {
          ws.send(JSON.stringify(msgs.turn));
          return;
        }
        if (msg.error) return finish('api-error', JSON.stringify(msg.error).slice(0, 200));
        if (msg.usageMetadata)
          usage = {
            input: msg.usageMetadata.promptTokenCount,
            output: msg.usageMetadata.responseTokenCount ?? msg.usageMetadata.candidatesTokenCount,
            total: msg.usageMetadata.totalTokenCount,
          };
        for (const part of msg.serverContent?.modelTurn?.parts || []) {
          if (part.inlineData?.data) {
            if (firstChunkMs === null) firstChunkMs = Date.now() - t0;
            mime = part.inlineData.mimeType;
            chunks.push(Buffer.from(part.inlineData.data, 'base64'));
            lastAudioAt = Date.now();
            clearTimeout(idle);
            idle = setTimeout(() => finish('idle'), 25000);
          }
        }
        if (msg.serverContent?.outputTranscription?.text) transcript.push(msg.serverContent.outputTranscription.text);
        if (msg.serverContent?.generationComplete) {
          sawGenerationComplete = true;
          if (opts.endOnGenerationComplete && !genGrace) genGrace = setTimeout(() => finish('generation-complete'), 1500);
        }
        if (msg.serverContent?.turnComplete) {
          sawTurnComplete = true;
          finish('complete');
        }
        if (msg.serverContent?.interrupted) finish('interrupted');
      } catch (e) {
        finish('parse-error', e.message);
      }
    });
    ws.addEventListener('error', () => finish('ws-error', 'websocket error'));
    ws.addEventListener('close', (e) => finish('ws-close', `code ${e.code}`));
  });
}
