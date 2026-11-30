"""Tally selector API usage from runs/selector/usage.jsonl (logged calls only; failed retries are in calls.json)."""
import json, collections
R = '/Users/siraj/github/poetry-bil-araby/voice-optimization/optimizer/runs/selector/'
c = collections.defaultdict(lambda: [0, 0, 0, 0])
for l in open(R + 'usage.jsonl'):
    j = json.loads(l)
    u = j.get('usage') or {}
    x = c[j['model']]
    x[0] += 1
    x[1] += u.get('promptTokenCount', 0)
    x[2] += u.get('candidatesTokenCount', 0)
    x[3] += u.get('thoughtsTokenCount', 0)
for k, v in c.items():
    print(k, 'calls/prompt/out/thoughts', v)
print(open(R + 'calls.json').read())
