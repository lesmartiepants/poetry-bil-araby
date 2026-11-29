from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import base64
import json
import subprocess
root=Path(__file__).parent
target=Path('/Users/siraj/Downloads/recitation-voice-preview.html')
key='<script type="application/json" id="data">'
data=json.loads(target.read_text().split(key,1)[1].split('</script>',1)[0])
poems=json.loads((root/'poems.json').read_text())
voices=[item['name'] for item in data['voices']]

def encode(job):
    poem,voice=job
    path=root/poem['id']/voice
    wav=path.with_suffix('.wav')
    m4a=path.with_suffix('.m4a')
    if not m4a.exists() or m4a.stat().st_mtime<wav.stat().st_mtime:
        subprocess.run(['ffmpeg','-v','error','-y','-i',str(wav),'-c:a','aac','-b:a','48k','-movflags','+faststart',str(m4a)],check=True)
    meta=json.loads(path.with_suffix('.json').read_text())
    duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(m4a)],text=True))
    assert meta['style']=='production-live'
    assert duration>1.4*len(poem['lines']),(poem['id'],voice,duration)
    return poem['id'],voice,dict(duration=duration,audio=base64.b64encode(m4a.read_bytes()).decode())

by_id={poem['id']:dict(id=poem['id'],title=poem['title'],poet=poem['poet'],mood=poem['mood'],
                       lines=poem['lines'],form=poem.get('form'),takes={}) for poem in poems}
with ThreadPoolExecutor(max_workers=6) as pool:
    for poem_id,voice,take in pool.map(encode,((poem,voice) for poem in poems for voice in voices)):
        by_id[poem_id]['takes'][voice]=take
data['excerpts']=list(by_id.values())
template=(root.parent/'audition-template.html').read_text()
updated=target.with_suffix('.html.new')
updated.write_text(template.replace('__AUDIO_DATA__',json.dumps(data,ensure_ascii=False).replace('<','\\u003c')))
updated.replace(target)
for excerpt in data['excerpts']:
    times=[take['duration'] for take in excerpt['takes'].values()]
    print(excerpt['title'],len(excerpt['lines']),'lines',len(times),'takes',round(min(times)),round(max(times)),'seconds')
print('Saved',round(target.stat().st_size/1e6,2),'MB')
