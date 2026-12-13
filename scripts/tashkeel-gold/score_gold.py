"""Build the gold key (agreed passes + tie-breaks) and score candidates against it."""
import json,re,sys,glob,collections
sys.path.insert(0,'/Users/siraj/github/poetry-bil-araby/.claude/worktrees/tashkeel/scripts')
from tashkeel_common import split_lines
G='/private/tmp/pba-tashkeel-vote/gold'
exec(open(f'{G}/merge_passes.py').read().split("def load")[0])   # reuse canon()
passes=json.load(open(f'{G}/passes.json'))
key=json.load(open(f'{G}/tiebreak-key.json'))
tb={}
for part in ('dev','eval'):
    try:
        for o in map(json.loads,open(f'{G}/tiebreak-{part}.out.jsonl')): tb[o['n']]=o
    except FileNotFoundError: pass
dis=json.load(open(f'{G}/disagreements.json'))
pick={}
for k in key:
    o=tb.get(k['n'])
    if o: pick[(k['id'],k['line'],k['word_index'])]=(o['word'],o['confidence'])
gold={}
for p in passes:
    w=p['gold_A'].split()
    for i in p['diff_words']:
        if (p['id'],p['line'],i) in pick: w[i]=pick[(p['id'],p['line'],i)][0]
    gold[(p['id'],p['line'])]={'words':w,'uncertain':p['uncertain'],'packet':p['packet']}
# candidates from packets
cand=collections.defaultdict(dict)
for f in glob.glob('/private/tmp/pba-tashkeel-vote/review/*-0*.md'):
    pid=ln=None
    for l in open(f):
        m=re.match(r'## Poem (\d+)',l)
        if m:pid=int(m.group(1))
        m=re.match(r'### line (\d+)',l)
        if m:ln=int(m.group(1))
        for name in ('source','catt','v3','vote'):
            if l.startswith(name+':'):cand[name][(pid,ln)]=l[len(name)+1:].strip().replace('[[','').replace(']]','')
exp={json.loads(l)['id']:json.loads(l) for l in open('/private/tmp/pba-tashkeel-vote/export.jsonl')}
for (pid,ln) in gold:
    r=exp[pid];t=r.get('diacritized_content') or r['content']
    ls=split_lines(t)
    if ln<len(ls):cand['production'][(pid,ln)]=ls[ln]
def score(name,split,skip_unc=True):
    W=E=0;poems=collections.defaultdict(lambda:[0,0]);
    for k,g in gold.items():
        if not g['packet'].startswith(split) or (skip_unc and g['uncertain']):continue
        c=cand[name].get(k)
        if c is None:continue
        cw=c.split()
        if len(cw)!=len(g['words']):continue
        e=sum(canon(a)!=canon(b) for a,b in zip(cw,g['words']))
        W+=len(cw);E+=e;poems[k[0]][0]+=1;poems[k[0]][1]+=e>0
    clean=sum(1 for v in poems.values() if v[1]==0)
    lines_bad=sum(v[1] for v in poems.values());lines=sum(v[0] for v in poems.values())
    return f'{name:11s} WER {100*E/W:5.1f}%  lines with error {100*lines_bad/lines:5.1f}%  poems fully clean {clean}/{len(poems)}'
for split in ('dev','eval'):
    print('==',split,'(uncertain lines excluded)')
    for n in ('production','source','catt','v3','vote'):print(score(n,split))
print('tie-breaks applied:',len(pick),'of',len(dis))
