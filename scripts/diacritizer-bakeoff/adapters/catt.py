"""CATT (abjadai/catt). argv[1] = eo | ed"""
import os, sys, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.dirname(__file__))
R = os.path.expanduser("~/.cache/diacritizer-bakeoff")
sys.path.insert(0, R + "/catt")
import torch, _util
from tashkeel_tokenizer import TashkeelTokenizer
kind = sys.argv[1]
tok = TashkeelTokenizer()
if kind == "eo":
    from eo_pl import TashkeelModel
    m = TashkeelModel(tok, max_seq_len=1024, n_layers=6, learnable_pos_emb=False)
    ck = R + "/weights/catt/best_eo_mlm_ns_epoch_193.pt"
else:
    from ed_pl import TashkeelModel
    m = TashkeelModel(tok, max_seq_len=1024, n_layers=3, learnable_pos_emb=False)
    ck = R + "/weights/catt/best_ed_mlm_ns_epoch_178.pt"
m.load_state_dict(torch.load(ck, map_location="cpu", weights_only=True))
m.eval()
_util.run(lambda ls: _util.per_word(ls, _util.chunked(lambda xs: m.do_tashkeel_batch(xs, 16, False), 500)))
