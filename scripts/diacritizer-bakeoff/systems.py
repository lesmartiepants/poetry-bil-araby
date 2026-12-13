"""System registry. `hints` = adapter can use partial diacritics in its input."""
from common import CACHE, HERE

PY = {k: str(CACHE / f"venv-{k}" / "bin" / "python") for k in ("mishkal", "nn", "camel")}
A = str(HERE / "adapters")
SYSTEMS = {
    "mishkal":      {"cmd": [PY["mishkal"], "-W", "ignore", f"{A}/mishkal.py"], "hints": False},
    "camel_mle":    {"cmd": [PY["camel"], "-W", "ignore", f"{A}/camel_mle.py"], "hints": False},
    "camel_bert":   {"cmd": [PY["camel"], "-W", "ignore", f"{A}/camel_bert.py"], "hints": False},
    "catt_eo":      {"cmd": [PY["nn"], "-W", "ignore", f"{A}/catt.py", "eo"], "hints": False},
    "catt_ed":      {"cmd": [PY["nn"], "-W", "ignore", f"{A}/catt.py", "ed"], "hints": False},
    "tashkeel_v3":  {"cmd": [PY["nn"], "-W", "ignore", f"{A}/tashkeel_v3.py"], "hints": False},
    "fine_tashkeel": {"cmd": [PY["nn"], "-W", "ignore", f"{A}/fine_tashkeel.py"], "hints": True},
    "etherll_350m": {"cmd": [PY["nn"], "-W", "ignore", f"{A}/etherll.py"], "hints": True},
    "turath":       {"cmd": [PY["nn"], "-W", "ignore", f"{A}/turath.py"], "hints": False},
}
