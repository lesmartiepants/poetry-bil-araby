"""turath1.0 (8M char Transformer, Shamela-trained, MIT). Uses the repo's inference.py class."""
import importlib.util, json, os, sys, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.dirname(__file__))
import torch, _util
W = os.path.expanduser("~/.cache/diacritizer-bakeoff/weights/yuujiElfahkrany__turath1.0")
spec = importlib.util.spec_from_file_location("turath_inf", W + "/inference.py")
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
vocab = json.load(open(W + "/vocab.json", encoding="utf-8"))
ck = torch.load(W + "/best_model.pt", map_location="cpu", weights_only=False)  # pickle: reviewed source, local only
a = ck["args"]
m = mod.TransformerDiacritizer(vocab_size=len(vocab), embed_dim=a.get("embed_dim", 512), n_heads=a.get("n_heads", 8),
                               n_layers=a.get("n_layers", 12), ffn_dim=a.get("ffn_dim", 2048), dropout=0.0, max_len=256)
m.load_state_dict(ck["model_state"]); m.eval()
_util.run(lambda ls: [mod.diacritize(l, m, vocab, torch.device("cpu"), 256) for l in ls])
