#!/bin/bash
# Full bake-off run; sequential so timings are not distorted. Etherll (very slow on CPU) runs on every 12th poem.
cd "$(dirname "$0")"
python3 run.py --systems mishkal,camel_mle,turath,catt_eo,catt_ed,tashkeel_v3,camel_bert,fine_tashkeel --sets ingold,hints,wikinews,tashkeela,sadeed25
python3 run.py --systems etherll_350m --sets ingold,hints --poem-stride 12
python3 run.py --systems etherll_350m --sets wikinews,tashkeela,sadeed25 --limit 0
