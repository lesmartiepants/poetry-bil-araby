"""Fresh-process footprint: python footprint.py <module> <item id>. Single thread. Prints RSS after model load and peak."""
import sys, time, json, importlib
from common import *
sys.argv = [sys.argv[0], '1'] + sys.argv[1:]
mod, iid = sys.argv[2], sys.argv[3]
base = peak_rss_mb()
m = importlib.import_module(mod)
after_load = peak_rss_mb()
it = next(i for i in items() if i['id'] == iid)
dur = len(load_wav(it)) / 16000
t = time.time(); m.align(it); w = time.time() - t
print(json.dumps({'module': mod, 'item': iid, 'audio_s': dur, 'rss_after_load_mb': round(after_load), 'peak_rss_mb': round(peak_rss_mb()), 'wall_s': round(w, 2), 'rtf': round(w / dur, 3)}))
