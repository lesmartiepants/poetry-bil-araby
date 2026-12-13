"""Adapter plumbing: stdin lines -> stdout lines, one output per input, same order."""
import re
import sys

MARKS = "ًٌٍَُِّْٰـ"
AR = re.compile("[ء-غف-يٱ]")


def strip(text):
    return "".join(c for c in text if c not in MARKS)


def run(fn, hints=False):
    """fn(list[str]) -> list[str]. Unless hints=True the input is stripped first."""
    lines = [l.rstrip("\n") for l in sys.stdin]
    src = lines if hints else [strip(l) for l in lines]
    out = []
    CH = 64
    for i in range(0, len(src), CH):
        chunk = src[i : i + CH]
        try:
            res = fn(chunk)
            if len(res) != len(chunk):
                raise ValueError("length mismatch")
        except Exception as e:  # retry line by line; an echo of the input is counted wrong by the scorer
            print(f"adapter error: {e!r}", file=sys.stderr)
            res = []
            for l in chunk:
                try:
                    r = fn([l])
                    res.append(r[0] if len(r) == 1 else l)
                except Exception as e2:
                    print(f"adapter error line: {e2!r}", file=sys.stderr)
                    res.append(l)
        out.extend(r.replace("\n", " ") for r in res)
        print(f"{min(i+CH,len(src))}/{len(src)}", file=sys.stderr, flush=True)
    sys.stdout.write("\n".join(out) + "\n")


def per_word(lines, fn_text):
    """Clean each line to Arabic words, diacritize the cleaned strings with
    fn_text(list[str])->list[str], then re-inject word by word. A word-count
    mismatch leaves the line undiacritized (counted wrong)."""
    cleaned = []
    for l in lines:
        ws = [w for w in l.split() if w]
        cleaned.append([("".join(c for c in w if AR.match(c) or c in MARKS)) for w in ws])
    texts = [" ".join(w for w in ws if w) for ws in cleaned]
    todo = [i for i, t in enumerate(texts) if t]
    done = dict(zip(todo, fn_text([texts[i] for i in todo]))) if todo else {}
    outs = [done.get(i, "") for i in range(len(texts))]
    res = []
    for l, ws, o in zip(lines, cleaned, outs):
        ow = o.split()
        idx = [i for i, w in enumerate(ws) if w]
        if not idx:
            res.append(l)
            continue
        if len(ow) != len(idx):
            res.append(l)
            continue
        orig = l.split()
        for i, w in zip(idx, ow):
            orig[i] = w
        res.append(" ".join(orig))
    return res


def chunked(fn_text, limit):
    """Wrap fn_text(list[str]) so each text is split at spaces into pieces <= limit chars."""
    def wrapped(texts):
        pieces, owner = [], []
        for ti, t in enumerate(texts):
            cur = ""
            for w in t.split():
                if cur and len(cur) + 1 + len(w) > limit:
                    pieces.append(cur); owner.append(ti); cur = w
                else:
                    cur = (cur + " " + w) if cur else w
            if cur:
                pieces.append(cur); owner.append(ti)
        outs = fn_text(pieces) if pieces else []
        res = [[] for _ in texts]
        for o, p in zip(owner, outs):
            res[o].append(p)
        return [" ".join(r) for r in res]
    return wrapped
