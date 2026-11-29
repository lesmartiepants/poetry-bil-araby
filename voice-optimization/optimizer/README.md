# Voice optimizer

Phase 1: local acoustic measures and calibration against the user's picks (no API calls).

    python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
    .venv/bin/python measure.py      # writes runs/calibration/measures.csv + embeddings
    .venv/bin/python calibrate.py    # writes report.md, review.html

Inputs: ../references.json. Outputs under runs/ are gitignored (audio and derived data).
