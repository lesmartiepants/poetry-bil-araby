// Regenerates web/public/voices/<Voice>.m4a: the first two bayts of Imru' al-Qays's "Qifa nabki",
// recited by each shortlisted voice with the one recitation persona (server/persona.js).
//
//   GEMINI_API_KEY=... node web/scripts/make-voice-previews.mjs [Voice ...]   (needs ffmpeg on PATH)
//
// The key comes from the environment only and is never written anywhere. Each clip is mono AAC at 64 kbps (PREVIEW_BITRATE overrides): about 16-21 s of speech, so roughly 120-170 KB. 28 kbps sounded thin and smeared; 64 kbps was picked by ear on 2026-12-09 from the same take at 16-96 kbps and lossless.
import { spawn } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geminiTts } from '../../server/redesign2.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'voices');
const VOICES = ['Orus', 'Enceladus', 'Iapetus', 'Zephyr', 'Autonoe', 'Sulafat'];
const BITRATE = process.env.PREVIEW_BITRATE ?? '64k';
const LINES = [
  'قِفَا نَبْكِ مِنْ ذِكْرَى حَبِيبٍ وَمَنْزِلِ',
  'بِسِقْطِ اللِّوَى بَيْنَ الدَّخُولِ فَحَوْمَلِ',
  'فَتُوضِحَ فَالْمِقْرَاةِ لَمْ يَعْفُ رَسْمُهَا',
  'لِمَا نَسَجَتْهَا مِنْ جَنُوبٍ وَشَمْأَلِ',
];

/** 24 kHz 16-bit mono PCM in, AAC in an .m4a out. */
function encode(pcm, file) {
  return new Promise((ok, bad) => {
    const ff = spawn(
      'ffmpeg',
      ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', '-',
        '-af', 'silenceremove=start_periods=1:start_threshold=-50dB:stop_periods=-1:stop_duration=0.5:stop_threshold=-50dB:stop_silence=0.3',
        '-c:a', 'aac', '-b:a', BITRATE, '-ac', '1', '-movflags', '+faststart', file],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    ff.on('error', bad);
    ff.on('close', (code) => (code === 0 ? ok() : bad(new Error(`ffmpeg exited ${code}`))));
    ff.stdin.end(pcm);
  });
}

if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');
mkdirSync(OUT, { recursive: true });
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : VOICES;
for (const voice of wanted) {
  let r;
  // The model now and then rambles on (one run gave 80 s); four lines are about 15-20 s, so ask again.
  for (let attempt = 0; attempt < 3; attempt++) {
    r = await geminiTts({ lines: LINES, voice });
    if (!r) throw new Error('no audio');
    if (r.pcm.length / 48000 < 30) break;
  }
  const file = join(OUT, `${voice}.m4a`);
  await encode(r.pcm, file);
  console.log(`${voice}: ${(r.pcm.length / 48000).toFixed(1)}s -> ${(statSync(file).size / 1024).toFixed(1)} KB`);
}
