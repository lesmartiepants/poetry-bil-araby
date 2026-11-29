// Request bodies. Track A is byte-for-byte the tts-reproduce.mjs bodyFor(): style in
// speech_metadata, NO temperature, NO systemInstruction. Track B mirrors tts-lab.mjs liveOnce().
import { API, LIVE_WS } from './config.mjs';

export const candidateText = (c) => c.style ?? c.systemInstruction;

export function trackABody(lines, style, voiceName) {
  return {
    contents: [{ parts: [{ text: lines.join('\n'), speech_metadata: { style } }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
    },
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
