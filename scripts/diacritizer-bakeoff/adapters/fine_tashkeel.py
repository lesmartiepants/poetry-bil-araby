"""Fine-Tashkeel (ByT5-base fine-tune, classical Arabic). argv[1] = strip | hints"""
import os, sys, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.dirname(__file__))
import torch, _util
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
W = os.path.expanduser("~/.cache/diacritizer-bakeoff/weights/basharalrfooh__Fine-Tashkeel")
tok = AutoTokenizer.from_pretrained(W)
m = AutoModelForSeq2SeqLM.from_pretrained(W).eval()
dev = "mps" if torch.backends.mps.is_available() and os.environ.get("BAKEOFF_MPS") else "cpu"
m.to(dev)

def gen(texts):
    enc = tok(texts, return_tensors="pt", padding=True).to(dev)
    with torch.no_grad():
        out = m.generate(**enc, max_new_tokens=int(enc["input_ids"].shape[1] * 2.6) + 8, num_beams=1)
    return [tok.decode(o, skip_special_tokens=True, clean_up_tokenization_spaces=False) for o in out]

def fn(ls):
    res = []
    for i in range(0, len(ls), 16):
        res += gen(ls[i:i + 16])
    return res
_util.run(_util.chunked(fn, 160), hints=True)
