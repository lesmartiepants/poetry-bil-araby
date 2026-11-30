"""Option 3: parseh/aligner-ar int8 ONNX (wav2vec2 XLSR-53 Arabic char CTC) + Viterbi forced alignment."""
import json, sys, time
import numpy as np, onnxruntime as ort
from common import *

M = f'{B}/m/parseh'
vocab = json.load(open(f'{M}/vocab.json'))
so = ort.SessionOptions(); so.intra_op_num_threads = int(sys.argv[1]) if len(sys.argv) > 1 else 1; so.inter_op_num_threads = 1
tag = f'opt3_parseh_t{so.intra_op_num_threads}'
t0 = time.time(); sess = ort.InferenceSession(f'{M}/model.int8.onnx', so, providers=['CPUExecutionProvider']); load_s = time.time() - t0
STRIDE, RF = 320, 400

def emissions(wave):
    x = (wave - wave.mean()) / np.sqrt(wave.var() + 1e-7)
    frames = (len(x) - RF) // STRIDE + 1
    import os; win, ctx = int(float(os.environ.get('WIN', '12')) * 50), 2 * 50
    outs = []
    for s in range(0, frames, win):
        e = min(frames, s + win); l = max(0, s - ctx); r = min(frames, e + ctx)
        seg = x[l * STRIDE:(r - 1) * STRIDE + RF][None].astype(np.float32)
        lg = sess.run(None, {'input_values': seg})[0][0]
        outs.append(lg[s - l:e - l])
    lg = np.concatenate(outs)
    lg = lg - lg.max(1, keepdims=True)
    return lg - np.log(np.exp(lg).sum(1, keepdims=True))

def align(it):
    words = flat(words_of(it))
    target, ranges = [], []
    for i, w in enumerate(words):
        ids = [vocab[c] for c in w if c in vocab and c != '|']
        if not ids: ranges.append(None); continue
        if target: target.append(vocab['|'])
        ranges.append((len(target), len(target) + len(ids) - 1)); target.extend(ids)
    lp = emissions(load_wav(it))
    path = ctc_viterbi(lp, target, 0)
    return word_starts_from_path(path, ranges, 0.02, 0.0125)

if __name__ == '__main__':
    rows = []
    for it in items():
        a = load_wav(it); dur = len(a) / 16000
        t = time.time(); st = align(it); w = time.time() - t
        save(tag, it, st, {'wall_s': w, 'audio_s': dur})
        rows.append((dur, w)); print(it['id'], f'{dur:.1f}s wall {w:.1f}s rtf {w/dur:.2f} rss {peak_rss_mb():.0f}MB', flush=True)
    json.dump({'option': tag, 'load_s': load_s, 'peak_rss_mb': peak_rss_mb(), 'audio_s': sum(r[0] for r in rows), 'wall_s': sum(r[1] for r in rows)}, open(f'{OUT}/{tag}.summary.json', 'w'))
