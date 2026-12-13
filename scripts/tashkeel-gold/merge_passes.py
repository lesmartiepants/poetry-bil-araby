"""Merge two independent Sonnet review passes into a gold key; list word-level disagreements."""
import json,re,glob,sys
M=set(chr(c) for c in range(0x64B,0x653)); SUK='ْ'; SH='ّ'; FATHA='َ'; FTAN='ً'
LONG=set('اوىي')
def units(w):
    o=[]
    for ch in w:
        if ch in M:
            if o:o[-1][1].add(ch)
        else:o.append([ch,set()])
    return o
def canon(w):
    u=units(w)
    for i,(c,m) in enumerate(u):
        if c in 'اٱ' and i>0 and FTAN in m: m.discard(FTAN); u[i-1][1].add(FTAN)   # tanween on alif -> previous letter
        if c=='ا':
            if FATHA in m and i>0: u[i-1][1].add(FATHA)
            m.discard(FATHA); m.discard(SUK)            # لاَ ≡ لَا ; sukun on alif
        if c in LONG and m=={SUK}: m.clear()                    # sukun on long vowel letter
        if c=='ا' and i==0 and m and m<= {'َ','ِ','ُ'}: m.clear()  # marks on (likely) wasl alif
        if c=='ا' and i>0 and u[i-1][0] in 'وفبكل' and i==1: m.clear()
    return tuple((c,frozenset(m)) for c,m in u)
def load(p): return {(o['id'],o['line']):o for o in map(json.loads,open(p))}
H='/private/tmp/pba-tashkeel-vote/h2h'
out=[];dis=[];stats={}
for fa in sorted(glob.glob(f'{H}/sonnet-A-*.jsonl')):
    p=fa.split('sonnet-A-')[1][:-6]; fb=f'{H}/sonnet-B-{p}.jsonl'
    try: A=load(fa);B=load(fb)
    except FileNotFoundError: continue
    W=D=0
    for k in A:
        a,b=A[k],B[k]; wa,wb=a['gold'].split(),b['gold'].split()
        diffs=[i for i,(x,y) in enumerate(zip(wa,wb)) if canon(x)!=canon(y)]
        W+=len(wa);D+=len(diffs)
        unc=a['verdict']=='uncertain' or b['verdict']=='uncertain'
        out.append({'packet':p,'id':k[0],'line':k[1],'gold_A':a['gold'],'gold_B':b['gold'],'agree':not diffs,'uncertain':unc,'diff_words':diffs,'note_A':a.get('note',''),'note_B':b.get('note','')})
        for i in diffs: dis.append({'packet':p,'id':k[0],'line':k[1],'i':i,'A':wa[i],'B':wb[i],'lineA':a['gold']})
    stats[p]=(W,D)
json.dump(out,open('/private/tmp/pba-tashkeel-vote/gold/passes.json','w'),ensure_ascii=False)
json.dump(dis,open('/private/tmp/pba-tashkeel-vote/gold/disagreements.json','w'),ensure_ascii=False)
TW=sum(w for w,d in stats.values());TD=sum(d for w,d in stats.values())
for p,(w,d) in stats.items():print(f'{p}: {d}/{w} words differ ({100*d/w:.1f}%)')
print(f'TOTAL {TD}/{TW} ({100*TD/TW:.1f}%), lines {len(out)}, uncertain lines {sum(o["uncertain"] for o in out)}')
