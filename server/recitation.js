// Recitation audio plumbing shared by the API route (server/redesign2.js) and pipelines/recitation/pregenerate-recitations.mjs:
// the Gemini 3.8 request, RIFF parsing (the C2PA fix), the take gates and the m4a encode.
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';
import { RECITATION_PERSONA } from './persona.js';

const run = promisify(execFile);

export const TTS_MODEL = 'gemini-3.8-flash-tts';
export const PCM_RATE = 24000;

/** The 25 Nov recipe, exactly: no temperature, no systemInstruction. Same body for generateContent and the Batch API. */
export const ttsBody = ({ lines, voice }) => ({
  contents: [
    { parts: [{ text: lines.join('\n'), speech_metadata: { style: RECITATION_PERSONA } }] },
  ],
  generationConfig: {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
  },
});

/**
 * Raw 16-bit PCM from what Gemini returned. 3.8 REST sends a RIFF WAV with a trailing ~7.7 KB `C2PA` chunk;
 * taking every byte after the header plays that metadata as a noise burst at the end. Walk the RIFF chunks and
 * keep only `data`, at its declared size. Anything that is not RIFF is already raw PCM and passes through unchanged.
 */
export function rawPcm(buf) {
  if (buf.length < 12 || buf.subarray(0, 4).toString('latin1') !== 'RIFF') return buf;
  for (let o = 12; o + 8 <= buf.length; ) {
    const id = buf.subarray(o, o + 4).toString('latin1');
    const size = buf.readUInt32LE(o + 4);
    if (id === 'data') return buf.subarray(o + 8, Math.min(buf.length, o + 8 + size));
    o += 8 + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

export const pcmSeconds = (pcm, rate = PCM_RATE) => Math.round((pcm.length / 2 / rate) * 100) / 100;

/**
 * Why a Gemini answer is not a usable take, or null. Refusal: no audio or blocked. Cut-off: it did not stop normally.
 * (No transcript check: the STT "missing line" flag was shown unreliable.)
 */
export function takeProblem({ finishReason, blockReason, hasAudio }) {
  if (
    blockReason ||
    !hasAudio ||
    /SAFETY|PROHIBITED|BLOCKLIST|RECITATION|SPII|IMAGE_SAFETY/i.test(finishReason ?? '')
  )
    return 'refusal';
  if (finishReason && finishReason !== 'STOP') return 'cutoff';
  return null;
}

/** Pull audio and the facts the gates need out of a generateContent response. */
export function parseTtsResponse(data) {
  const cand = data?.candidates?.[0];
  const b64 = cand?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
  const facts = {
    finishReason: cand?.finishReason,
    blockReason: data?.promptFeedback?.blockReason,
    hasAudio: !!b64,
  };
  return {
    pcm: b64 ? rawPcm(Buffer.from(b64, 'base64')) : null,
    problem: takeProblem(facts),
    ...facts,
  };
}

/** Where ffmpeg lives: FFMPEG_PATH, else the ffmpeg-static binary (npm downloads it at install, including on Render's Linux build). */
export async function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const { default: p } = await import('ffmpeg-static');
  if (!p) throw new Error('ffmpeg-static has no binary for this platform');
  return p;
}

const AAC = ['-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart'];

/** 16-bit mono PCM to AAC in an m4a container at 64 kbps. */
export async function pcmToM4a(pcm, rate = PCM_RATE) {
  const dir = await mkdtemp(join(tmpdir(), 'recit-'));
  try {
    const src = join(dir, 'in.pcm');
    const out = join(dir, 'out.m4a');
    await writeFile(src, pcm);
    await run(
      await ffmpegPath(),
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        's16le',
        '-ar',
        String(rate),
        '-ac',
        '1',
        '-i',
        src,
        ...AAC,
        out,
      ],
      { timeout: 60_000 }
    );
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Decode the delivery file on the same media timeline the player uses. */
export async function m4aToPcm(audio, maxSeconds) {
  const dir = await mkdtemp(join(tmpdir(), 'recit-'));
  try {
    const src = join(dir, 'in.m4a');
    await writeFile(src, audio);
    const { stdout } = await run(
      await ffmpegPath(),
      [
        '-v',
        'error',
        '-i',
        src,
        '-t',
        String(maxSeconds),
        '-ac',
        '1',
        '-ar',
        String(PCM_RATE),
        '-f',
        's16le',
        'pipe:1',
      ],
      { encoding: 'buffer', timeout: 15_000, maxBuffer: maxSeconds * PCM_RATE * 2 + 4096 }
    );
    return stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Any audio file (m4a, wav, mp3) to m4a 64k plus its duration in seconds, for hand-picked overrides. */
export async function fileToM4a(path) {
  const dir = await mkdtemp(join(tmpdir(), 'recit-'));
  try {
    const out = join(dir, 'out.m4a');
    const bin = await ffmpegPath();
    await run(bin, ['-y', '-loglevel', 'error', '-i', path, '-ac', '1', ...AAC, out], {
      timeout: 120_000,
    });
    // Duration: decode to null and read the last progress time.
    const { stderr } = await run(bin, ['-i', out, '-f', 'null', '-'], { timeout: 120_000 });
    const times = [...stderr.matchAll(/time=(\d+):(\d+):(\d+\.\d+)/g)];
    const t = times.at(-1);
    const duration = t ? +t[1] * 3600 + +t[2] * 60 + +t[3] : 0;
    return { audio: await readFile(out), duration: Math.round(duration * 100) / 100 };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
