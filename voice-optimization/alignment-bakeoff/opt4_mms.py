"""Option 4: MahmoudAshraf/mms-300m-1130-forced-aligner (romanized CTC, torch) with uroman + Viterbi."""
import sys, time, json, re, unicodedata
import numpy as np, torch
from transformers import Wav2Vec2ForCTC
import uroman
from common import *

torch.set_num_threads(int(sys.argv[1]) if len(sys.argv) > 1 else 1)
tag = f'opt4_mms_t{torch.get_num_threads()}'
M = f'{B}/m/mms'
vocab = json.load(open(f'{M}/vocab.json'))
t0 = time.time(); model = Wav2Vec2ForCTC.from_pretrained(M).eval(); load_s = time.time() - t0
ur = uroman.Uroman()
STRIDE, RF = 320, 400

def roman(w):
    r = ur.romanize_string(w, lcode='ara').lower()
    return [vocab[c] for c in r if c in vocab and c not in '<>']

def emissions(wave):
    x = torch.from_numpy((wave - wave.mean()) / np.sqrt(wave.var() + 1e-7)).float()[None]
    frames = (x.shape[-1] - RF) // STRIDE + 1
    win, ctx = 600, 100; outs = []
    with torch.inference_mode():
        for s in range(0, frames, win):
            e = min(frames, s + win); l = max(0, s - ctx); r = min(frames, e + ctx)
            lg = model(x[:, l * STRIDE:(r - 1) * STRIDE + RF]).logits[0]
            outs.append(torch.log_softmax(lg[s - l:e - l], -1))
    return torch.cat(outs).numpy()

def align(it):
    words = flat(words_of(it)); target, ranges = [], []
    for w in words:
        ids = roman(w)
        if not ids: ranges.append(None); continue
        ranges.append((len(target), len(target) + len(ids) - 1)); target.extend(ids)
    path = ctc_viterbi(emissions(load_wav(it)), target, 0)
    return word_starts_from_path(path, ranges, 0.02, 0.0125)

if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[2] == 'probe':
        it = items()[0]; print(it['lines'][0], [''.join(k for k, v in vocab.items() if v == i) for i in roman(it['lines'][0].split()[0])]); print(ur.romanize_string(it['lines'][0], lcode='ara')); sys.exit()
    rows = []
    for it in items():
        dur = len(load_wav(it)) / 16000
        t = time.time(); st = align(it); w = time.time() - t
        save(tag, it, st, {'wall_s': w, 'audio_s': dur}); rows.append((dur, w))
        print(it['id'], f'{dur:.1f}s wall {w:.1f}s rtf {w/dur:.2f} rss {peak_rss_mb():.0f}MB', flush=True)
    json.dump({'option': tag, 'load_s': load_s, 'peak_rss_mb': peak_rss_mb(), 'audio_s': sum(r[0] for r in rows), 'wall_s': sum(r[1] for r in rows)}, open(f'{OUT}/{tag}.summary.json', 'w'))
