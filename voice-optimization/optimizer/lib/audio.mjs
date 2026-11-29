// WAV wrapping, m4a encode, end-burst diagnostic. Audio is never trimmed.
import { execFileSync } from 'node:child_process';

export function wavFromPcm(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Strip a RIFF header if the API returned one, return raw 16-bit PCM. */
// 3.8 REST TTS returns a WAV with a trailing C2PA provenance chunk (~7.7 KB). Taking every byte after
// the 'data' header played that metadata as a ~160 ms noise burst, so walk the RIFF chunks and keep only
// the 'data' chunk, honouring its declared size. Nothing audible is cut.
export function rawPcm(buf) {
  if (buf.subarray(0, 4).toString() !== 'RIFF') return buf;
  for (let o = 12; o + 8 <= buf.length; ) {
    const id = buf.subarray(o, o + 4).toString();
    const size = buf.readUInt32LE(o + 4);
    if (id === 'data') return buf.subarray(o + 8, Math.min(buf.length, o + 8 + size));
    o += 8 + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}
export const rateFromMime = (mime) => Number(mime?.match(/rate=(\d+)/)?.[1] || 24000);

export function encodeM4a(wavPath, m4aPath) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavPath, '-ac', '1', '-c:a', 'aac', '-b:a', '64k', m4aPath]);
}

/** Diagnostic only (same method as the lab QA): trailing run of 10 ms windows louder than 2x overall RMS. */
export function endBurst(pcm, rate = 24000) {
  const n = Math.floor(pcm.length / 2);
  if (n < 1000) return { burstMs: 0, peak: 0, clipped: 0 };
  const s = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + n * 2));
  let sq = 0;
  let peak = 0;
  let clipped = 0;
  for (let i = 0; i < n; i += 1) {
    const a = Math.abs(s[i]);
    if (a > peak) peak = a;
    if (a >= 32700) clipped += 1;
    sq += s[i] * s[i];
  }
  const rms = Math.sqrt(sq / n);
  const win = Math.round(rate / 100);
  let burstN = 0;
  for (let e = n; e - win > 0; e -= win) {
    let q = 0;
    for (let i = e - win; i < e; i += 1) q += s[i] * s[i];
    if (Math.sqrt(q / win) > 2 * rms) burstN += win;
    else break;
  }
  return { burstMs: Math.round((burstN / rate) * 1000), peak: +(peak / 32768).toFixed(3), clipped };
}
