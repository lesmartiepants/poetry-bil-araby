"""Reading profile: per-line nuance tokens for each reference clip. Local audio analysis only, NO API calls.

Usage: python profile.py [--out runs/profile]
Reads  ../references.json, runs/calibration/wav/*.wav (decoded by measure.py), poem text.
Writes runs/profile/profiles.json  (everything profile_analyze.py needs)
       runs/profile/signatures.txt (one readable line per clip)

Design notes
- Stored poem lines are hemistichs for classical poems (two stored lines = one bayt: sadr / ajz) and
  poetic lines for the free-verse poem 85954. We segment at STORED-LINE level (the voices pause after
  almost every hemistich), then label each unit sadr/ajz; the pause after a sadr is the "caesura".
- Every threshold is relative to the clip's own medians/spread (each voice is its own baseline) and was
  fixed before looking at the liked / not-picked labels. They are NOT tuned for separation.
- The final 0.4 s of each clip (known end burst) is ignored.
"""
import argparse, json, re, warnings
from pathlib import Path

import numpy as np
import librosa
import parselmouth
from scipy.ndimage import median_filter, uniform_filter1d
from scipy.signal import find_peaks

import measure as M
from measure import SR, HOP, FRAME, TRIM_END, REF_ROOT, runs

warnings.filterwarnings("ignore")
HOP_S = HOP / SR
FREE_VERSE = {"85954"}            # stored lines are poetic lines, not hemistichs
MIN_PAUSE_S = 0.06
ARABIC_LETTER = re.compile(r"[ء-ي]")

# --- thresholds (documented, relative to the clip's own baseline) ---
END_R = 0.40            # |f0 change over last 0.4 s| / clip f0 std (semitones) to call RISE / FALL
SUSPEND_HIGH = 0.30     # level ending held this many f0 std above clip median -> SUSPEND
STRETCH_X = 1.5         # last voiced run >= 1.5x clip median of last voiced runs
PAUSE_SHORT, PAUSE_LONG = 0.75, 1.35   # pause / clip median pause
CAES_TIGHT = 0.6        # sadr pause < 0.6 x clip median ajz pause (tight), >= 1.0x wide
TEMPO_SLOW, TEMPO_FAST = 0.88, 1.12    # line articulation rate / clip median
PROM_HEIGHT, PROM_PROM, PROM_DIST = 2.0, 1.2, 25   # combined z peaks; 25 frames = 250 ms
BUILD_DB = 2.0          # last-third minus first-third loudness, relative to clip median change
# breath: band-limited noise burst inside a pause
BR_MARGIN, BR_ABOVE_DB, BR_HF_DB, BR_FLAT, BR_MIN, BR_MAX = 8, 8.0, -9.0, 0.03, 12, 90


def seg_runs(mask, a, b):
    return [(a + s, a + e) for s, e in runs(mask[a:b])]


def analyse(clip, lines, paired):
    y_full, _ = librosa.load(REF_ROOT / "optimizer/runs/calibration/wav" / f"{clip['id']}.wav", sr=SR, mono=True)
    y = y_full[: -int(TRIM_END * SR)]
    S = np.abs(librosa.stft(y, n_fft=1024, hop_length=HOP, center=True)) ** 2
    fr = librosa.fft_frequencies(sr=SR, n_fft=1024)
    tot = S.sum(0) + 1e-12
    hf_db = 10 * np.log10(S[(fr >= 2000) & (fr <= 6000)].sum(0) / tot + 1e-12)
    flat = librosa.feature.spectral_flatness(S=S ** 0.5)[0]
    rms = librosa.feature.rms(y=y, frame_length=FRAME, hop_length=HOP, center=True)[0]
    db = 20 * np.log10(rms + 1e-7)
    nfr = min(len(db), S.shape[1], len(flat))
    db, hf_db, flat = db[:nfr], hf_db[:nfr], flat[:nfr]
    t = np.arange(nfr) * HOP_S
    thr = np.percentile(db, 95) - 30.0
    speech = db > thr
    sr_ = runs(speech)
    first, last = sr_[0][0], sr_[-1][1]

    # ---- F0 ----
    snd = parselmouth.Sound(y.astype(np.float64), sampling_frequency=SR)
    pitch = snd.to_pitch_ac(time_step=0.01, pitch_floor=70, pitch_ceiling=400)
    f0 = pitch.selected_array["frequency"]
    ft = pitch.xs()
    voiced = f0 > 0
    st = np.full(len(f0), np.nan)
    st[voiced] = 12 * np.log2(f0[voiced] / 100.0)
    if voiced.sum() > 5:  # kill octave glitches
        vi = np.where(voiced)[0]
        st[vi] = median_filter(st[vi], size=3, mode="nearest")
    st_med, st_sd = float(np.nanmedian(st)), float(np.nanstd(st))

    # ---- segmentation ----
    n_lines = len(lines)
    K = n_lines - 1
    cand = [(a, b) for a, b in runs(~speech) if a > first and b < last and (b - a) * HOP_S >= MIN_PAUSE_S]
    cand_sorted = sorted(cand, key=lambda p: p[1] - p[0], reverse=True)
    chosen = sorted(cand_sorted[:K])
    plen_sorted = [(b - a) * HOP_S for a, b in cand_sorted]
    pK = plen_sorted[K - 1] if len(plen_sorted) >= K else 0.0
    pK1 = plen_sorted[K] if len(plen_sorted) > K else 0.0
    letters = [len(ARABIC_LETTER.findall(l)) for l in lines]
    cum = np.cumsum(letters)[:-1] / max(1, sum(letters))
    span0, span1 = first * HOP_S, last * HOP_S
    if len(chosen) == K:
        centers = np.array([(a + b) / 2 * HOP_S for a, b in chosen])
        pos_err = float(np.mean(np.abs((centers - span0) / (span1 - span0) - cum)))
    else:
        pos_err = float("nan")
    ratio = pK / pK1 if pK1 > 0 else float("inf")
    if len(chosen) < K:
        status, why = "mismatch", f"only {len(cand)} pauses >= {MIN_PAUSE_S}s for {K} line breaks"
    elif pK >= 0.15 and (ratio >= 1.2 or pos_err <= 0.05):
        status, why = "clean", ""
    else:
        status = "uncertain"
        why = f"K-th pause {pK:.2f}s vs next {pK1:.2f}s (ratio {ratio:.2f}), position error {pos_err:.2f}"
    conf = {"status": status, "why": why, "pause_K_s": round(pK, 3), "pause_K1_s": round(pK1, 3),
            "ratio": None if ratio == float("inf") else round(ratio, 2), "pos_err": None if np.isnan(pos_err) else round(pos_err, 3),
            "n_pauses_found": len(cand), "K": K}

    # unit boundaries in frames
    starts = [first] + [b for a, b in chosen]
    ends = [a for a, b in chosen] + [last]
    nU = len(starts)
    pauses = [(b - a) * HOP_S for a, b in chosen]  # pause after unit i (i < nU-1)
    med_pause = float(np.median(pauses)) if pauses else 0.0

    # ---- breath (inside the chosen pauses) ----
    inter = []
    for a, b in chosen:
        if b - a > 2 * BR_MARGIN:
            inter.append(np.arange(a + BR_MARGIN, b - BR_MARGIN))
    allpf = np.concatenate(inter) if inter else np.array([], int)
    pfloor = float(np.percentile(db[allpf], 10)) if len(allpf) else -80.0
    breath = []
    for a, b in chosen:
        lo, hi = a + BR_MARGIN, b - BR_MARGIN
        res = {"breath": False, "dur_s": 0.0, "hf_db": None}
        if hi - lo >= BR_MIN:
            idx = np.arange(lo, hi)
            m = (db[idx] > pfloor + BR_ABOVE_DB) & (db[idx] < thr) & (hf_db[idx] > BR_HF_DB) & (flat[idx] > BR_FLAT)
            # close 2-frame gaps
            m2 = m.copy()
            for i in range(1, len(m) - 1):
                if not m[i] and m[i - 1] and m[i + 1]:
                    m2[i] = True
            rr = [(s, e) for s, e in runs(m2) if BR_MIN <= e - s <= BR_MAX]
            if rr:
                s, e = max(rr, key=lambda r: r[1] - r[0])
                res = {"breath": True, "dur_s": round((e - s) * HOP_S, 2), "hf_db": round(float(np.mean(hf_db[idx[s:e]])), 1),
                       "t": round((idx[s]) * HOP_S, 2)}
        breath.append(res)

    # ---- frame-level helpers ----
    # combined emphasis curve (f0 z + energy z), speech frames only
    st_i = np.interp(t, ft, np.where(np.isnan(st), st_med, st))
    st_s = uniform_filter1d(st_i, 15)
    db_s = uniform_filter1d(db, 15)
    sp_idx = np.where(speech)[0]
    z_f = (st_s - st_s[sp_idx].mean()) / (st_s[sp_idx].std() + 1e-9)
    z_e = (db_s - db_s[sp_idx].mean()) / (db_s[sp_idx].std() + 1e-9)
    comb = z_f + z_e

    letters_u = letters
    rows = []
    for i in range(nU):
        a, b = starts[i], ends[i]
        ta, tb = a * HOP_S, b * HOP_S
        r = {"i": i, "start": round(ta, 2), "end": round(tb, 2), "text": lines[i] if len(lines) == nU else "",
             "role": ("sadr" if i % 2 == 0 else "ajz") if paired else "line"}
        # end contour: last 0.4 s of voiced speech
        vm = (ft >= ta) & (ft <= tb) & voiced
        vt, vs = ft[vm], st[vm]
        r["end"] = r["end"]
        endtok, change = "NA", None
        if len(vt) >= 8:
            tv = vt[-1]
            w = (vt >= tv - 0.4)
            if w.sum() >= 8:
                slope = np.polyfit(vt[w], vs[w], 1)[0]
                change = slope * 0.4
                rr_ = change / st_sd
                lvl = float(np.mean(vs[vt >= tv - 0.15]))
                if rr_ > END_R:
                    endtok = "RISE"
                elif rr_ < -END_R:
                    endtok = "FALL"
                elif lvl > st_med + SUSPEND_HIGH * st_sd:
                    endtok = "SUSPEND"
                else:
                    endtok = "LEVEL"
        r["END"], r["end_change_st"] = endtok, None if change is None else round(float(change), 2)
        # last voiced run duration (gaps <= 30 ms bridged)
        lastrun = 0.0
        if len(vt) >= 2:
            k = len(vt) - 1
            while k > 0 and vt[k] - vt[k - 1] <= 0.031:
                k -= 1
            lastrun = float(vt[-1] - vt[k] + 0.01)
        r["last_voiced_s"] = round(lastrun, 3)
        # pause after
        r["pause_s"] = round(pauses[i], 3) if i < nU - 1 else None
        r["breath"] = bool(breath[i]["breath"]) if i < nU - 1 else False
        r["breath_dur_s"] = breath[i]["dur_s"] if i < nU - 1 else 0.0
        # tempo
        sp_frames = int(speech[a:b].sum())
        r["rate_lps"] = round(letters_u[i] / (sp_frames * HOP_S), 2) if i < len(letters_u) and sp_frames > 0 else None
        # prominence
        seg = comb[a:b]
        pk, props = find_peaks(seg, height=PROM_HEIGHT, prominence=PROM_PROM, distance=PROM_DIST)
        r["prom_n"] = int(len(pk))
        if len(pk):
            strongest = pk[int(np.argmax(seg[pk]))]
            fpos = strongest / max(1, b - a)
            r["PROMPOS"] = "E" if fpos < 1 / 3 else ("M" if fpos < 2 / 3 else "L")
        else:
            r["PROMPOS"] = "-"
        # build
        sd_ = db[a:b][speech[a:b]]
        if len(sd_) >= 30:
            n3 = len(sd_) // 3
            r["build_db"] = round(float(sd_[-n3:].mean() - sd_[:n3].mean()), 2)
        else:
            r["build_db"] = None
        rows.append(r)

    # clip-relative token assignment
    lv = [r["last_voiced_s"] for r in rows if r["last_voiced_s"] > 0]
    med_lv = float(np.median(lv)) if lv else 1.0
    rates = [r["rate_lps"] for r in rows if r["rate_lps"]]
    med_rate = float(np.median(rates)) if rates else 1.0
    bd = [r["build_db"] for r in rows if r["build_db"] is not None]
    med_bd = float(np.median(bd)) if bd else 0.0
    ajz_p = [r["pause_s"] for r in rows if r["pause_s"] is not None and r["role"] == "ajz"]
    med_ajz = float(np.median(ajz_p)) if ajz_p else med_pause
    for r in rows:
        r["MADD"] = "STRETCH" if r["last_voiced_s"] >= STRETCH_X * med_lv and r["last_voiced_s"] > 0 else "-"
        if r["pause_s"] is None:
            r["PAUSE"] = "END"
        else:
            q = r["pause_s"] / med_pause if med_pause else 1
            r["PAUSE"] = "SHORT" if q < PAUSE_SHORT else ("LONG" if q > PAUSE_LONG else "MED")
        if paired and r["role"] == "sadr" and r["pause_s"] is not None:
            q = r["pause_s"] / med_ajz if med_ajz else 1
            r["CAES"] = "tight" if q < CAES_TIGHT else ("even" if q < 1.0 else "wide")
        else:
            r["CAES"] = "-"
        if r["rate_lps"]:
            q = r["rate_lps"] / med_rate
            r["TEMPO"] = "SLOW" if q < TEMPO_SLOW else ("FAST" if q > TEMPO_FAST else "EVEN")
        else:
            r["TEMPO"] = "NA"
        r["PROMN"] = "P" + (str(r["prom_n"]) if r["prom_n"] < 3 else "3+")
        if r["build_db"] is None:
            r["BUILD"] = "NA"
        else:
            d = r["build_db"] - med_bd
            r["BUILD"] = "BUILD" if d > BUILD_DB else ("FADE" if d < -BUILD_DB else "STEADY")
    return {"id": clip["id"], "poemId": str(clip["poemId"]), "voice": clip["voice"], "label": clip["label"],
            "audio": clip["audio"], "paired": paired, "n_lines": n_lines, "n_units": nU, "seg": conf,
            "duration_s": round(len(y) / SR, 2), "med_pause_s": round(med_pause, 3), "med_ajz_pause_s": round(med_ajz, 3),
            "med_last_voiced_s": round(med_lv, 3), "med_rate_lps": round(med_rate, 2), "f0_sd_st": round(st_sd, 2),
            "pause_floor_db": round(pfloor, 1), "lines": rows}


def signature(p):
    out = []
    for r in p["lines"]:
        parts = [r["END"]]
        if r["MADD"] == "STRETCH":
            parts.append("STRETCH")
        if r["CAES"] != "-":
            parts.append("caes-" + r["CAES"])
        if r["PAUSE"] != "END":
            parts.append(r["PAUSE"] + ("+breath" if r["breath"] else ""))
        if r["TEMPO"] not in ("EVEN", "NA"):
            parts.append(r["TEMPO"])
        parts.append(r["PROMN"] + (("@" + r["PROMPOS"]) if r["PROMPOS"] != "-" else ""))
        if r["BUILD"] in ("BUILD", "FADE"):
            parts.append(r["BUILD"])
        out.append(f"L{r['i'] + 1} " + "·".join(parts))
    return " | ".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(REF_ROOT / "optimizer/runs/profile"))
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    poems = M.load_poems()
    refs = json.loads((REF_ROOT / "references.json").read_text())["clips"]
    profiles = []
    for c in refs:
        lines = poems[str(c["poemId"])]
        p = analyse(c, lines, str(c["poemId"]) not in FREE_VERSE)
        p["signature"] = signature(p)
        profiles.append(p)
        print(f"{c['id']:<28} {c['label']:<10} seg={p['seg']['status']:<9} units={p['n_units']}/{p['n_lines']}")
    (out / "profiles.json").write_text(json.dumps(profiles, ensure_ascii=False, indent=1))
    with open(out / "signatures.txt", "w") as f:
        for p in profiles:
            f.write(f"{p['id']} [{p['label']}] seg={p['seg']['status']}\n  {p['signature']}\n")
    print("wrote", out / "profiles.json")


if __name__ == "__main__":
    main()
