"""Local (no API) acoustic + transcript features per take.

Usage as a module: feats(wav_path, n_lines, n_letters) -> dict.
All pause/breath thresholds come from measure.py (relative to the take's own loudness).
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import librosa
import parselmouth
import measure as M
from measure import SR, HOP, FRAME, TRIM_END, runs


def feats(path, n_lines, n_letters):
    y_full, _ = librosa.load(path, sr=SR, mono=True)
    r = M.measure(y_full, n_lines, n_letters)
    y = y_full[: -int(TRIM_END * SR)]
    rms = librosa.feature.rms(y=y, frame_length=FRAME, hop_length=HOP, center=True)[0]
    db = 20 * np.log10(rms + 1e-7)
    thr = np.percentile(db, 95) - 30.0
    speech = db > thr
    sr_ = runs(speech)
    first, last = sr_[0][0], sr_[-1][1]
    allp = [(a, b) for (a, b) in runs(~speech) if a > first and b < last and (b - a) >= 6]
    pl = np.array([(b - a) * 0.01 for a, b in allp]) if allp else np.zeros(0)
    r["n_gaps_60ms"] = len(pl)
    r["gaps_per_line"] = len(pl) / max(n_lines, 1)
    r["pause_cv"] = float(pl.std() / pl.mean()) if len(pl) > 2 else 0.0
    r["short_pauses"] = int(((pl >= .15) & (pl < .4)).sum())          # mid-hemistich-ish
    r["short_pauses_per_line"] = r["short_pauses"] / max(n_lines, 1)
    r["pause_max_s"] = float(pl.max()) if len(pl) else 0.0
    r["breath_per_line"] = r["breath_count"] / max(n_lines, 1)
    r["pause_count_excess"] = r["pause_count"] - (n_lines - 1)
    # speech-segment length regularity (very uneven phrasing = hesitation)
    seg = np.array([(b - a) * 0.01 for a, b in sr_])
    r["seg_cv"] = float(seg.std() / seg.mean()) if len(seg) > 2 else 0.0
    # pitch contour: sing-song periodicity + movement
    snd = parselmouth.Sound(y.astype(np.float64), sampling_frequency=SR)
    pitch = snd.to_pitch_ac(time_step=0.01, pitch_floor=70, pitch_ceiling=400)
    f0 = pitch.selected_array["frequency"]
    v = f0 > 0
    st = np.full(len(f0), np.nan)
    st[v] = 12 * np.log2(f0[v] / 100.0)
    idx = np.arange(len(st))
    if v.sum() > 50:
        c = np.interp(idx, idx[v], st[v])
        c = c - c.mean()
        # remove slow trend (>3 s) so declination is not periodicity
        k = 300
        tr = np.convolve(c, np.ones(k) / k, mode="same")
        d = c - tr
        ac = np.correlate(d, d, "full")[len(d) - 1:]
        ac = ac / (ac[0] + 1e-9)
        lo, hi = 40, min(150, len(ac) - 1)
        r["f0_period_peak"] = float(ac[lo:hi].max()) if hi > lo else 0.0
        dv = np.abs(np.diff(st[v]))
        r["f0_mov_st_per_s"] = float(np.median(dv) * 100)
        r["f0_jump_frac"] = float((dv > 3).mean())   # octave-ish / large jumps
        r["f0_q95_q5"] = float(np.percentile(st[v], 95) - np.percentile(st[v], 5))
        r["f0_std_detr"] = float(d.std())
    else:
        for k in ["f0_period_peak", "f0_mov_st_per_s", "f0_jump_frac", "f0_q95_q5", "f0_std_detr"]:
            r[k] = np.nan
    # loudness dynamics
    sdb = db[speech]
    r["rms_std_db"] = float(sdb.std())
    return r
