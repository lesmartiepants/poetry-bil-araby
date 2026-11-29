// Request bodies. Track A is byte-for-byte the tts-reproduce.mjs bodyFor(): style in
// speech_metadata, NO temperature, NO systemInstruction. Track B mirrors tts-lab.mjs liveOnce().
import { API, LIVE_WS } from './config.mjs';

export const candidateText = (c) => c.style ?? c.systemInstruction;

/** extra: {temperature, seed}. A null/undefined field is omitted entirely, so the default body stays the chooser recipe byte for byte. */
export function trackABody(lines, style, voiceName, extra = {}) {
  const gc = {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
  };
  if (extra.temperature != null) gc.temperature = extra.temperature;
  if (extra.seed != null) gc.seed = extra.seed;
  return {
    contents: [{ parts: [{ text: lines.join('\n'), speech_metadata: { style } }] }],
    generationConfig: gc,
  };
}
export const trackAUrl = (model) => `${API}/models/${model}:generateContent`;

/** Live session messages: setup, then the user turn (raw poem, turnComplete true as in the lab). */
export function trackBMessages(lines, systemInstruction, voiceName, model) {
  return {
    url: LIVE_WS, // the key is appended at connect time and never stored
    setup: {
      setup: {
        model: `models/${model}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
        },
        systemInstruction: { parts: [{ text: systemInstruction }] },
        outputAudioTranscription: {},
      },
    },
    turn: { clientContent: { turns: [{ role: 'user', parts: [{ text: lines.join('\n') }] }], turnComplete: true } },
  };
}
