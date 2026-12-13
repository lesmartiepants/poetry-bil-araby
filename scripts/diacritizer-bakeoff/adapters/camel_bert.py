import os, sys, warnings
warnings.filterwarnings("ignore")
os.environ.setdefault("CAMELTOOLS_DATA", os.path.expanduser("~/.cache/diacritizer-bakeoff/camel_data"))
sys.path.insert(0, os.path.dirname(__file__))
import _util
from camel_tools.disambig.bert import BERTUnfactoredDisambiguator
d = BERTUnfactoredDisambiguator.pretrained("msa")

def one(l):
    ws = l.split()
    if not ws:
        return l
    return " ".join(r.analyses[0].analysis["diac"] if r.analyses else w for w, r in zip(ws, d.disambiguate(ws)))
_util.run(lambda ls: [one(l) for l in ls])
