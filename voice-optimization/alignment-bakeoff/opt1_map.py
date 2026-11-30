"""Map gemini-3.5-transcribe word_info cues onto our known words (normalized DP over word sequences)."""
import json, re, glob, os, unicodedata
import numpy as np
from common import *

AL = str.maketrans({'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه', 'ؤ': 'و', 'ئ': 'ي', 'ء': ''})
def norm(w):
    w = unicodedata.normalize('NFKD', w)
    w = ''.join(c for c in w if 'ء' <= c <= 'ي' or c in 'ٱ')  # drops tashkeel, tatweel, punctuation, Latin
    return w.translate(AL)

def lev(a, b):
    if not a and not b: return 0.0
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[-1] / max(len(a), len(b))

def cues_of(body):
    out = []
    for s in body.get('steps', []):
        for c in s.get('content', []):
            for a in c.get('annotations', []) or []:
                if a.get('type') == 'word_info':
                    out.append((a['text'], float(a['start_offset'].rstrip('s')), float(a['end_offset'].rstrip('s'))))
    return out

def map_words(known, cues, accept=0.5):
    n, m = len(known), len(cues); K = [norm(w) for w in known]; C = [norm(c[0]) for c in cues]
    D = np.zeros((n + 1, m + 1)); D[:, 0] = np.arange(n + 1); D[0, :] = np.arange(m + 1)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            D[i, j] = min(D[i - 1, j] + 1, D[i, j - 1] + 1, D[i - 1, j - 1] + lev(K[i - 1], C[j - 1]) * 2 * (1 if True else 0))
    i, j, out = n, m, [None] * n
    while i > 0 and j > 0:
        c = lev(K[i - 1], C[j - 1]) * 2
        if abs(D[i, j] - (D[i - 1, j - 1] + c)) < 1e-9:
            if c / 2 <= accept: out[i - 1] = cues[j - 1][1]
            i -= 1; j -= 1
        elif abs(D[i, j] - (D[i - 1, j] + 1)) < 1e-9: i -= 1
        else: j -= 1
    return out

if __name__ == '__main__':
    usage = {'audio_tok': 0, 'out_tok': 0, 'think_tok': 0}; lat = []
    for it in items():
        f = f'{OUT}/opt1_raw/{it["id"]}.json'
        if not os.path.exists(f): continue
        r = json.load(open(f)); body = r['body']; cues = cues_of(body)
        known = flat(words_of(it))
        st = map_words(known, cues)
        dur = it['duration']
        save('opt1_gemini', it, st, {'wall_s': r['ms'] / 1000, 'audio_s': dur, 'n_cues': len(cues), 'n_known': len(known)})
        u = body['usage']; usage['audio_tok'] += next((x['tokens'] for x in u['input_tokens_by_modality'] if x['modality'] == 'audio'), 0)
        usage['out_tok'] += u.get('total_output_tokens', 0); usage['think_tok'] += u.get('total_thought_tokens', 0); lat.append(r['ms'])
        print(it['id'], len(known), len(cues), sum(x is not None for x in st))
    audio_min = sum(i['duration'] for i in items() if os.path.exists(f'{OUT}/opt1_raw/{i["id"]}.json')) / 60
    cost = usage['audio_tok'] * 2 / 1e6 + (usage['out_tok']) * 12 / 1e6
    json.dump({'option': 'opt1_gemini', 'calls': len(lat), 'audio_min': audio_min, **usage, 'cost_usd': cost, 'cost_per_audio_min_usd': cost / audio_min,
               'median_latency_s': float(np.median(lat)) / 1000, 'max_latency_s': max(lat) / 1000}, open(f'{OUT}/opt1_gemini.summary.json', 'w'))
    print(usage, cost, cost / audio_min)
