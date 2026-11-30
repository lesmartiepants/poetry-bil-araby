"""Option 2: FastConformer-Quran CTC (int8 ONNX mirror; the fp16 file is behind a manual-approval gate)."""
import sys, time, unicodedata
import os
import numpy as np, onnxruntime as ort
from common import *

M = f'{B}/m/fc2'
toks = [l.rstrip('\n').rsplit(' ', 1)[0] for l in open(f'{M}/tokens.txt', encoding='utf-8')]
tok2id = {t: i for i, t in enumerate(toks)}
BLANK = 1024
so = ort.SessionOptions(); so.intra_op_num_threads = int(sys.argv[1]) if len(sys.argv) > 1 else 1; so.inter_op_num_threads = 1
if os.environ.get('LEAN') == '1': so.enable_cpu_mem_arena = False; so.enable_mem_pattern = False
CHUNK = float(os.environ.get('CHUNK', '0'))  # seconds; 0 = whole take at once
tag = f'opt2_fastconformer_t{so.intra_op_num_threads}' + (f'_chunk{int(CHUNK)}' if CHUNK else '')
t0 = time.time(); sess = ort.InferenceSession(f'{M}/model_int8.onnx', so, providers=['CPUExecutionProvider']); load_s = time.time() - t0
if os.path.exists(f'{M}/mel80.npy'): MEL = np.load(f'{M}/mel80.npy')  # slaney mel basis; librosa only needed to create it
else:
    import librosa
    MEL = librosa.filters.mel(sr=16000, n_fft=512, n_mels=80, fmin=0, fmax=8000, norm='slaney').astype(np.float32); np.save(f'{M}/mel80.npy', MEL)
WIN = np.hanning(401)[:-1].astype(np.float32)  # periodic hann 400

def features(x):
    x = np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]]).astype(np.float32)
    pad = np.pad(x, 256)  # center=True, constant pad
    n = 1 + (len(pad) - 512) // 160
    idx = np.arange(512)[None] + 160 * np.arange(n)[:, None]
    fr = pad[idx]
    fr[:, :400] *= WIN; fr[:, 400:] = 0  # window of 400 centred in 512 fft? NeMo pads window to n_fft centered
    # NeMo/torch pads a 400 window to 512 centred: shift
    fr = pad[idx]; w = np.zeros(512, np.float32); w[56:456] = WIN; fr = fr * w
    p = np.abs(np.fft.rfft(fr, axis=1)) ** 2
    mel = np.log(p @ MEL.T + 2 ** -24)
    mean = mel.mean(0, keepdims=True); std = mel.std(0, ddof=1, keepdims=True) + 1e-5
    return ((mel - mean) / std).T.astype(np.float32)  # (80,T)

def run(wave):
    f = features(wave)[None]
    return sess.run(None, {'audio_signal': f, 'length': np.array([f.shape[2]], np.int64)})[0][0]

def emissions(wave):
    if not CHUNK or len(wave) <= (CHUNK + 4) * 16000: return run(wave)
    # chunk with 2 s context each side; 80 ms frame = 1280 samples; keep chunk edges on the frame grid
    FR = 1280; core = int(CHUNK * 16000) // FR * FR; ctx = 2 * 16000 // FR * FR; outs = []
    for s in range(0, len(wave), core):
        l = max(0, s - ctx); r = min(len(wave), s + core + ctx)
        lp = run(wave[l:r]); a = (s - l) // FR; n = min(core, len(wave) - s) // FR + (1 if len(wave) - s < core else 0)
        outs.append(lp[a:a + max(1, n)])
    return np.concatenate(outs)

def bpe(word):
    """Fewest-pieces segmentation of '▁'+word using tokens.txt pieces; unknown chars dropped."""
    s = '▁' + ''.join(c for c in word if any((c in t) for t in ()) or True)
    n = len(s); INF = 10 ** 9
    best = [(INF, 0)] * (n + 1); best[0] = (0, 0); prev = [0] * (n + 1)
    for i in range(n):
        if best[i][0] >= INF:
            # unknown char: skip it at cost
            if i + 1 <= n and best[i + 1][0] > best[i][0] + 50:
                pass
            continue
        for j in range(i + 1, min(n, i + 12) + 1):
            if s[i:j] in tok2id:
                c = best[i][0] + 1
                if c < best[j][0]: best[j] = (c, i); prev[j] = i
        if best[i + 1][0] >= INF:  # skip unknown char
            best[i + 1] = (best[i][0] + 100, i); prev[i + 1] = -i - 1
    out, j = [], n
    while j > 0:
        i = prev[j] if prev[j] >= 0 else -prev[j] - 1
        if prev[j] >= 0 and s[i:j] in tok2id: out.append(tok2id[s[i:j]])
        j = i
    return out[::-1]

def align(it):
    words = flat(words_of(it)); target, ranges = [], []
    for w in words:
        ids = bpe(w)
        if not ids: ranges.append(None); continue
        ranges.append((len(target), len(target) + len(ids) - 1)); target.extend(ids)
    lp = emissions(load_wav(it))
    path = ctc_viterbi(lp, target, BLANK)
    return word_starts_from_path(path, ranges, 0.08, 0.0), lp

def greedy(lp):
    a = lp.argmax(1); out = []; p = -1
    for x in a:
        if x != p and x != BLANK: out.append(toks[x])
        p = x
    return ''.join(out).replace('▁', ' ')

if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[2] == 'probe':
        it = items()[0]; lp = emissions(load_wav(it)); print(lp.shape, greedy(lp)); print(' '.join(it['lines'])); sys.exit()
    rows = []
    for it in items():
        dur = len(load_wav(it)) / 16000
        t = time.time(); st, _ = align(it); w = time.time() - t
        save(tag, it, st, {'wall_s': w, 'audio_s': dur}); rows.append((dur, w))
        print(it['id'], f'{dur:.1f}s wall {w:.1f}s rtf {w/dur:.2f} rss {peak_rss_mb():.0f}MB', flush=True)
    json.dump({'option': tag, 'load_s': load_s, 'peak_rss_mb': peak_rss_mb(), 'audio_s': sum(r[0] for r in rows), 'wall_s': sum(r[1] for r in rows)}, open(f'{OUT}/{tag}.summary.json', 'w'))
