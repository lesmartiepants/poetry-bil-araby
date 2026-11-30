"""Per-line dynamics ("storytelling") features. Segment a take into n_lines units at its n_lines-1 longest
internal pauses (same idea as profile.py), then measure per line: tempo, loudness, pitch range, pause before/after.
Returns arrays; scoring against text-predicted weights happens in story_eval.py."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import re
import numpy as np
import librosa
import parselmouth
from measure import SR, HOP, FRAME, TRIM_END, runs


def perline(path, lines):
    n = len(lines)
    letters = np.array([max(len(re.findall(r'[ء-ي]', l)), 1) for l in lines], float)
    y_full, _ = librosa.load(path, sr=SR, mono=True)
    y = y_full[: -int(TRIM_END * SR)]
    rms = librosa.feature.rms(y=y, frame_length=FRAME, hop_length=HOP, center=True)[0]
    db = 20 * np.log10(rms + 1e-7)
    speech = db > np.percentile(db, 95) - 30.0
    sr_ = runs(speech)
    first, last = sr_[0][0], sr_[-1][1]
    gaps = [(a, b) for (a, b) in runs(~speech) if a > first and b < last and (b - a) >= 6]
    if len(gaps) < n - 1:
        return None
    top = sorted(sorted(gaps, key=lambda g: g[1] - g[0], reverse=True)[: n - 1])
    bounds = [(first, top[0][0])] if n > 1 else [(first, last)]
    for i in range(1, n - 1):
        bounds.append((top[i - 1][1], top[i][0]))
    if n > 1:
        bounds.append((top[-1][1], last))
    pb = np.array([0.0] + [(g[1] - g[0]) * .01 for g in top])          # pause before line i
    pa = np.array([(g[1] - g[0]) * .01 for g in top] + [0.0])          # pause after line i
    snd = parselmouth.Sound(y.astype(np.float64), sampling_frequency=SR)
    pitch = snd.to_pitch_ac(time_step=0.01, pitch_floor=70, pitch_ceiling=400)
    f0 = pitch.selected_array['frequency']
    st = np.where(f0 > 0, 12 * np.log2(np.maximum(f0, 1) / 100.0), np.nan)
    dur, loud, rng, f0m, fall = [], [], [], [], []
    for a, b in bounds:
        dur.append(max((b - a) * .01, .05))
        sp = speech[a:b]
        loud.append(db[a:b][sp].mean() if sp.any() else db[a:b].mean())
        s = st[a:b]; s = s[~np.isnan(s)]
        rng.append(np.percentile(s, 95) - np.percentile(s, 5) if len(s) > 10 else np.nan)
        f0m.append(s.mean() if len(s) > 10 else np.nan)
    dur = np.array(dur)
    return dict(tempo=letters / dur, dur=dur, loud=np.array(loud), rng=np.array(rng), f0m=np.array(f0m), pb=pb, pa=pa)
