"""Phase 1: objective acoustic measures per reference clip. Local only, no API calls.

Usage: python measure.py [--out runs/calibration]
Inputs: ../references.json (relative to voice-optimization/, resolved against REF_ROOT).
All scoring features ignore the final 0.4 s of each clip (known end burst);
the burst is reported separately in diagnostic columns.
"""
import argparse, csv, json, os, re, subprocess
from pathlib import Path

import numpy as np
import librosa
import parselmouth

SR = 24000
HOP = 240  # 10 ms
FRAME = 720  # 30 ms
TRIM_END = 0.4
REF_ROOT = Path(os.environ.get("VO_ROOT", "/Users/siraj/github/poetry-bil-araby/voice-optimization"))
FFMPEG = "/opt/homebrew/bin/ffmpeg"
ARABIC_LETTER = re.compile(r"[ء-ي]")


def load_poems():
    poems = {}
    for p in json.loads((REF_ROOT / "audition-2026-11-25/more/poems.json").read_text()):
        poems[str(p["id"])] = p["lines"]
    one = json.loads((REF_ROOT / "audition-2026-11-25/poem.json").read_text())
    poems.setdefault("86021", one["lines"])
    try:
        res = json.loads((REF_ROOT / "tts-lab/results.json").read_text())["poems"]
        for k, v in res.items():
            poems.setdefault(str(k), v["lines"])
    except Exception:
        pass
    return poems


def decode(src, dst):
    if not dst.exists():
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(SR), str(dst)], check=True)
    y, _ = librosa.load(dst, sr=SR, mono=True)
    return y


def runs(mask):
    """Yield (start, end_exclusive) index runs where mask is True."""
    out, start = [], None
    for i, m in enumerate(mask):
        if m and start is None:
            start = i
        elif not m and start is not None:
            out.append((start, i)); start = None
    if start is not None:
        out.append((start, len(mask)))
    return out


def measure(y_full, n_lines, n_letters):
    r = {}
    # diagnostics on the full clip
    n100, n400 = int(0.1 * SR), int(TRIM_END * SR)
    r["full_dur_s"] = len(y_full) / SR
    r["end100_peak"] = float(np.max(np.abs(y_full[-n100:])))
    r["end400_peak"] = float(np.max(np.abs(y_full[-n400:])))
    r["end100_clipped"] = int(np.sum(np.abs(y_full[-n100:]) >= 0.999))
    r["end400_clipped"] = int(np.sum(np.abs(y_full[-n400:]) >= 0.999))
    body_rms = np.sqrt(np.mean(y_full[:-n400] ** 2)) + 1e-9
    r["end_burst_db_vs_body"] = float(20 * np.log10((np.sqrt(np.mean(y_full[-n400:] ** 2)) + 1e-9) / body_rms))

    y = y_full[:-n400]
    r["duration_s"] = len(y) / SR
    rms = librosa.feature.rms(y=y, frame_length=FRAME, hop_length=HOP, center=True)[0]
    db = 20 * np.log10(rms + 1e-7)
    t = np.arange(len(db)) * HOP / SR
    thr = np.percentile(db, 95) - 30.0
    speech = db > thr
    sruns = runs(speech)
    first, last = sruns[0][0], sruns[-1][1]
    # internal pauses only (leading/trailing silence excluded)
    pauses = [(a, b) for (a, b) in runs(~speech) if a > first and b < last and (b - a) * HOP / SR >= 0.15]
    plen = np.array([(b - a) * HOP / SR for a, b in pauses])
    r["pause_count"] = len(pauses)
    r["pause_mean_s"] = float(plen.mean()) if len(plen) else 0.0
    r["pause_std_s"] = float(plen.std()) if len(plen) else 0.0
    long_p = [(a, b) for (a, b) in pauses if (b - a) * HOP / SR >= 0.4]
    r["long_pause_count"] = len(long_p)
    r["long_pause_ratio"] = len(long_p) / len(pauses) if pauses else 0.0
    r["line_count"] = n_lines
    r["long_pauses_vs_breaks"] = len(long_p) - (n_lines - 1) if n_lines else np.nan
    r["long_pause_per_break"] = len(long_p) / (n_lines - 1) if n_lines and n_lines > 1 else np.nan
    span_s = (last - first) * HOP / SR
    speech_s = span_s - float(plen.sum())
    r["speech_s"] = speech_s
    r["pause_time_frac"] = float(plen.sum()) / span_s if span_s else 0.0
    r["letters"] = n_letters
    r["letters_per_s_overall"] = n_letters / (len(y) / SR) if n_letters else np.nan
    r["articulation_rate_lps"] = n_letters / speech_s if n_letters and speech_s > 0 else np.nan

    # pitch
    snd = parselmouth.Sound(y.astype(np.float64), sampling_frequency=SR)
    pitch = snd.to_pitch_ac(time_step=0.01, pitch_floor=70, pitch_ceiling=400)
    f0 = pitch.selected_array["frequency"]
    ft = pitch.xs()
    voiced = f0 > 0
    st = np.full_like(f0, np.nan)
    st[voiced] = 12 * np.log2(f0[voiced] / 100.0)
    s = st[voiced]
    r["voiced_frac"] = float(voiced.mean())
    r["f0_mean_hz"] = float(np.mean(f0[voiced]))
    r["f0_range_st"] = float(np.percentile(s, 95) - np.percentile(s, 5))
    r["f0_std_st"] = float(np.std(s))
    slopes = []
    for a, b in long_p:
        pt = a * HOP / SR
        m = (ft >= pt - 0.5) & (ft < pt) & voiced
        if m.sum() >= 8:
            slopes.append(np.polyfit(ft[m], st[m], 1)[0])
    r["line_end_fall_st_per_s"] = float(np.mean(slopes)) if slopes else np.nan
    r["line_end_fall_n"] = len(slopes)

    # loudness over speech frames
    sdb = db[speech]
    r["rms_range_db"] = float(np.percentile(sdb, 95) - np.percentile(sdb, 5))
    r["rms_slope_db_per_s"] = float(np.polyfit(t[speech], sdb, 1)[0])

    # breaths: low-energy, high-flatness runs of 100-500 ms inside internal pauses
    flat = librosa.feature.spectral_flatness(y=y, n_fft=1024, hop_length=HOP)[0]
    n = min(len(flat), len(db))
    cand = np.zeros(len(db), bool)
    for a, b in pauses:
        for i in range(a, b):
            if i < n and flat[i] > 0.2 and db[i] > thr - 25:
                cand[i] = True
    r["breath_count"] = sum(1 for a, b in runs(cand) if 0.1 <= (b - a) * HOP / SR <= 0.5)
    return r


def embed(wav_paths_y):
    try:
        from resemblyzer import VoiceEncoder
    except Exception as e:  # pragma: no cover
        print("resemblyzer unavailable, skipping embeddings:", e)
        return None
    enc = VoiceEncoder()
    out = {}
    for cid, y in wav_paths_y.items():
        y16 = librosa.resample(y, orig_sr=SR, target_sr=16000)
        out[cid] = enc.embed_utterance(y16.astype(np.float32))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path(__file__).parent / "runs/calibration"))
    args = ap.parse_args()
    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    (out / "wav").mkdir(exist_ok=True); (out / "emb").mkdir(exist_ok=True)
    refs = json.loads((REF_ROOT / "references.json").read_text())["clips"]
    poems = load_poems()
    rows, trimmed = [], {}
    for c in refs:
        y = decode(REF_ROOT / c["audio"], out / "wav" / f"{c['id']}.wav")
        lines = poems.get(str(c["poemId"]))
        letters = sum(len(ARABIC_LETTER.findall(l)) for l in lines) if lines else 0
        m = measure(y, len(lines) if lines else 0, letters)
        trimmed[c["id"]] = y[: -int(TRIM_END * SR)]
        rows.append({"id": c["id"], "label": c["label"], "voice": c["voice"], "poemId": c["poemId"],
                     "model": c["model"], "audio": c["audio"], **m})
        print("measured", c["id"])
    embs = embed(trimmed)
    if embs:
        for cid, v in embs.items():
            np.save(out / "emb" / f"{cid}.npy", v)
    cols = list(rows[0].keys())
    with open(out / "measures.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols); w.writeheader(); w.writerows(rows)
    print("wrote", out / "measures.csv")


if __name__ == "__main__":
    main()
