import os, sys, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.expanduser("~/.cache/diacritizer-bakeoff/mishkal-fork"))
import _util
import mishkal.tashkeel as t
v = t.TashkeelClass()
_util.run(lambda ls: [v.tashkeel(l) for l in ls])
