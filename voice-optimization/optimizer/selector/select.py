"""FROZEN selector v0 ("fastest sibling"). See FROZEN.md. No API calls, stdlib only.
Usage: python select.py <run_dir> [out.json]
Groups the run's gate-passing takes by (poemId, voice) and picks the one with the highest letters/s
(= shortest duration, the same poem text). accept is True for every pick (no validated reject rule exists);
confidence is "low" when the poem has a single candidate take.
"""
import json, sys, wave, os, collections

run = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else None
m = json.load(open(os.path.join(run, 'manifest.json')))


def dur(t):
    p = os.path.join(run, t['wav'])
    try:
        with wave.open(p) as w:
            return w.getnframes() / w.getframerate()
    except Exception:
        return t.get('durationS')


groups = collections.defaultdict(list)
for t in m['takes']:
    d = dur(t)
    if d and t.get('pass', True):
        groups[(t['poemId'], t['voice'])].append((d, t['takeId']))
res = {}
for (poem, voice), ts in sorted(groups.items()):
    ts.sort()
    res[f'{poem}|{voice}'] = dict(pick=ts[0][1], accept=True, confidence='low' if len(ts) < 2 else 'pace-only',
                                  ranking=[t for _, t in ts], durations={t: round(d, 2) for d, t in ts})
js = json.dumps(res, indent=1)
if out:
    open(out, 'w').write(js)
else:
    print(js)
