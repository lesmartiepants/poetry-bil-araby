import difflib
import json
import pathlib
import sys
import time
import unicodedata
import mlx_whisper

root=pathlib.Path(__file__).parent
poems=json.loads((root/'poems.json').read_text())
if len(sys.argv)>1: poems=[poem for poem in poems if poem['id'] in sys.argv[1:]]
model='/tmp/bilaraby-word-sync.lSlaAf/whisper'
def norm(value):
    return ''.join(c for c in unicodedata.normalize('NFD',value).replace('ى','ي') if unicodedata.category(c).startswith('L'))
end=time.monotonic()+240
while time.monotonic()<end:
    progress=0
    for poem in poems:
        folder=root/poem['id']
        expected=[norm(word) for line in poem['lines'] for word in line.split()]
        for meta in sorted(folder.glob('*.json')):
            audit=folder/(meta.stem+'.audit')
            wav=meta.with_suffix('.wav')
            if audit.exists() or not wav.is_file():
                continue
            result=mlx_whisper.transcribe(str(wav),path_or_hf_repo=model,language='ar',condition_on_previous_text=False,temperature=0)
            got=[norm(word) for word in result['text'].split() if norm(word)]
            pairs=difflib.SequenceMatcher(None,expected,got,autojunk=False).get_matching_blocks()
            matched=sum(block.size for block in pairs)
            tail=sum(max(0,min(len(expected),b.a+b.size)-max(len(expected)-8,b.a)) for b in pairs)
            audit.write_text(json.dumps(dict(expected=len(expected),heard=len(got),matched=matched,tailMatches=tail,ending=' '.join(got[-12:]),text=result['text']),ensure_ascii=False))
            print(poem['id'],meta.stem,matched,'/',len(expected),'tail',tail,'length',len(got),flush=True)
            progress+=1
    if sum(len(list((root/p['id']).glob('*.audit'))) for p in poems)==16*len(poems):
        break
    if not progress:
        time.sleep(3)
