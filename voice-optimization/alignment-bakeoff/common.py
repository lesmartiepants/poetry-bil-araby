"""Shared helpers: data loading, CTC Viterbi forced alignment, metrics."""
import json, os, re, resource, time
import numpy as np

B = '/Users/siraj/.claude/jobs/0510d406/tmp/bakeoff'
DATA = f'{B}/data'
WAV = f'{B}/wav16'
OUT = f'{B}/out'


def items():
    its = json.load(open(f'{DATA}/items.json'))
    return [i for i in its if i.get('file')]


def words_of(it):
    """Same tokenization as server/word-alignment.js validCues: line.trim().split(/\\s+/u)."""
    return [[w for w in re.split(r'\s+', l.strip()) if w] for l in it['lines']]


def flat(x):
    return [w for line in x for w in line]


def load_wav(it):
    import soundfile as sf
    a, sr = sf.read(f'{WAV}/{it["id"]}.wav', dtype='float32')
    assert sr == 16000
    return a


def peak_rss_mb():
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1048576  # bytes on macOS


def ctc_viterbi(logp, target, blank):
    """logp (T,V) log-probs, target list of token ids. Returns per-frame state index (0..2L)
    state s odd => token (s-1)//2, even => blank. Standard CTC Viterbi, numpy."""
    T = logp.shape[0]
    L = len(target)
    S = 2 * L + 1
    NEG = -1e30
    lab = np.full(S, blank, dtype=np.int64)
    lab[1::2] = target
    # skip allowed into odd state s from s-2 when label differs
    skip = np.zeros(S, dtype=bool)
    for s in range(3, S, 2):
        skip[s] = target[(s - 1) // 2] != target[(s - 3) // 2]
    em = logp[:, lab]  # (T,S)
    dp = np.full(S, NEG, dtype=np.float32)
    dp[0] = em[0, 0]
    if S > 1:
        dp[1] = em[0, 1]
    back = np.zeros((T, S), dtype=np.int8)  # 0 stay,1 from s-1,2 from s-2
    for t in range(1, T):
        a = dp
        b = np.concatenate(([NEG], dp[:-1]))
        c = np.concatenate(([NEG, NEG], dp[:-2]))
        c = np.where(skip, c, NEG)
        stack = np.stack([a, b, c])
        arg = stack.argmax(0)
        dp = stack[arg, np.arange(S)] + em[t]
        back[t] = arg
    s = S - 1 if S == 1 or dp[S - 1] >= dp[S - 2] else S - 2
    path = np.zeros(T, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = s
        s -= int(back[t, s])
    return path


def word_starts_from_path(path, word_token_ranges, frame_sec, offset=0.0):
    """word_token_ranges: list of (first_tok, last_tok) or None. Start = first frame at the first token's state."""
    first = {}
    for t, s in enumerate(path):
        if s % 2 == 1:
            first.setdefault((s - 1) // 2, t)
    out = []
    for r in word_token_ranges:
        if r is None or r[0] not in first:
            out.append(None)
        else:
            out.append(round(first[r[0]] * frame_sec + offset, 3))
    return out


def regroup(flat_starts, it):
    out, k = [], 0
    for line in words_of(it):
        out.append(flat_starts[k:k + len(line)])
        k += len(line)
    return out


def save(opt, it, starts_flat, meta):
    os.makedirs(f'{OUT}/{opt}', exist_ok=True)
    json.dump({'id': it['id'], 'wordStarts': regroup(starts_flat, it), **meta},
              open(f'{OUT}/{opt}/{it["id"]}.json', 'w'))
