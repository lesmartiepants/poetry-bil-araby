import base64
import json
import re
import subprocess
from pathlib import Path
root=Path(__file__).parent
poem=json.loads((root/'poem.json').read_text())
voices={match[0]:match[1:] for match in re.findall(
    r"name: '([^']+)', descriptor: '([^']+)', gender: '([fm])'",
    Path('web/core/voices.ts').read_text())}
recordings=[]
for name in poem['voices']:
    wav=root/(name+'.m4a')
    meta=json.loads((root/(name+'.json')).read_text())
    assert meta['revision']=='structured-style' and meta['model']==poem['model'],name
    assert wav.is_file() and wav.stat().st_size>10000,name
    duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(wav)],text=True))
    assert 8<duration<24,(name,duration)
    descriptor,gender=voices[name]
    recordings.append(dict(name=name,descriptor=descriptor,gender=gender,duration=duration,audio=base64.b64encode(wav.read_bytes()).decode()))
assert len(recordings)==16
destination=Path('/Users/siraj/Downloads/recitation-voice-preview.html')
template=(root/'audition-template.html').read_text()
destination.write_text(template.replace('__AUDIO_DATA__',json.dumps(dict(lines=poem['lines'],voices=recordings),ensure_ascii=False).replace('<','\\u003c')))
print(destination, len(recordings), 'voices', destination.stat().st_size, 'bytes')
