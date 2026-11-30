"""Run the CURRENT worker code path (server/word-alignment/service.py word_cues, torch fp32) single-threaded on a few files
to calibrate this machine against the production log timings (78 s for 42.5 s, 92 s for 60 s)."""
import sys, time, json
sys.path.insert(0, '../../server/word-alignment'); sys.path.insert(0, '../../investigations/live-word-sync-poc/ctc-worker')
import numpy as np, torch
torch.set_num_threads(1)
import service
from huggingface_hub import snapshot_download
from common import *
model = snapshot_download(service.MODEL_ID, revision=service.MODEL_REVISION, allow_patterns=['config.json', 'preprocessor_config.json', 'pytorch_model.bin', 'special_tokens_map.json', 'vocab.json'])
engine = service.ArabicCtcEngine(model)
want = ['16677_Zephyr', '49036_Orus', '6818_Zephyr']
out = []
for it in items():
    if it['id'] not in want: continue
    import subprocess
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', it['file'], '-ac', '1', '-ar', '24000', '-f', 's16le', 'pipe:1'], capture_output=True).stdout
    dur = len(pcm) / 48000
    t = time.time(); r = service.word_cues(engine, pcm, it['lines']); w = time.time() - t
    ref = flat(it['ref']['wordStarts']); got = flat(r['wordStarts'])
    d = [abs(a - b) for a, b in zip(ref, got) if a is not None and b is not None]
    out.append({'id': it['id'], 'audio_s': dur, 'wall_s': w, 'rtf': w / dur, 'max_diff_vs_stored_ms': 1000 * max(d), 'null_match': [a is None for a in ref] == [b is None for b in got]})
    print(out[-1], f'rss {peak_rss_mb():.0f}MB', flush=True)
json.dump(out, open(f'{OUT}/current_worker_local.json', 'w'))
