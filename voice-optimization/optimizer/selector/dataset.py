"""Build the labelled take table: takeId, poem, arm, voice, ship(0/1), wav path, stt text, gates."""
import json

R = '/Users/siraj/github/poetry-bil-araby/voice-optimization/optimizer/runs/'
HERE = __file__.rsplit('/', 1)[0]
P = HERE + '/../candidates/'


def poems():
    d = {}
    for f in ['round3-poems.json', 'round4-poems.json']:
        for p in json.load(open(P + f))['poems']:
            d[p['id']] = p
    return d


def load():
    rows = []
    m3 = json.load(open(R + 'A-r3/manifest.json'))
    lab = {}
    for ln in open(R + 'A-r3/results-user.txt'):
        if ln.startswith('#') or not ln.strip():
            continue
        k, v = ln.split()
        lab[k] = int(v)
    for t in m3['takes']:
        k1 = f"{t['arm']}-{t['poemId']}-t{t['take']}"
        k2 = f"{t['arm']}-{t['poemId']}"
        k = k1 if k1 in lab else k2
        if k in lab:
            rows.append(dict(t, run='A-r3', ship=lab[k]))
    m4 = json.load(open(R + 'A-r4/manifest.json'))
    u = json.load(open(R + 'A-r4/results-user.json'))
    for t in m4['takes']:
        if t['takeId'] in u['ship']:
            rows.append(dict(t, run='A-r4', ship=int(u['ship'][t['takeId']])))
    for r in rows:
        r['path'] = R + r['run'] + '/' + r['wav']
    return rows


if __name__ == '__main__':
    import collections
    rows = load()
    print(len(rows))
    print(collections.Counter((r['voice'], r['ship']) for r in rows))
    byp = collections.defaultdict(list)
    for r in rows:
        if r['voice'] == 'Enceladus':
            byp[r['poemId']].append(r['ship'])
    n = 0
    mixed = 0
    for p, v in byp.items():
        y = sum(v); no = len(v) - y; n += y * no; mixed += (y > 0 and no > 0)
        print(p, len(v), y)
    print('enc pairs yes/no', n, 'poems', len(byp), 'mixed poems', mixed)
