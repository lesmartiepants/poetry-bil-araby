"""Etherll/Tashkeel-350M-v2 (Granite-4.0-h 350M decoder LLM, greedy)."""
import os, sys, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.dirname(__file__))
import torch, _util
from transformers import AutoModelForCausalLM, AutoTokenizer
W = os.path.expanduser("~/.cache/diacritizer-bakeoff/weights/Etherll__Tashkeel-350M-v2")
tok = AutoTokenizer.from_pretrained(W)
tok.padding_side = "left"
m = AutoModelForCausalLM.from_pretrained(W, torch_dtype=torch.float32).eval()

def fn(ls):
    res = []
    for i in range(0, len(ls), 8):
        prompts = [tok.apply_chat_template([{"role": "user", "content": "قم بتشكيل هذا النص :\n" + l}],
                                           add_generation_prompt=True, tokenize=False) for l in ls[i:i + 8]]
        enc = tok(prompts, return_tensors="pt", padding=True, add_special_tokens=False)
        with torch.no_grad():
            out = m.generate(**enc, do_sample=False, max_new_tokens=int(max(len(l) for l in ls[i:i+8]) * 2.2) + 16)
        res += [tok.decode(o[enc["input_ids"].shape[1]:], skip_special_tokens=True).strip() for o in out]
    return res
_util.run(_util.chunked(fn, 160), hints=True)
