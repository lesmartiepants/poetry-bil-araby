"""Authenticated, single-model service for aligning complete Arabic recitations."""

import argparse
import base64
import binascii
from functools import partial
from hmac import compare_digest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
from threading import Lock
import unicodedata

import numpy as np

# Reuse the model, resampler, and forced-alignment search that the pilot used.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] /
                       'investigations/live-word-sync-poc/ctc-worker'))
from worker import ArabicCtcEngine, INPUT_SAMPLE_RATE, MODEL_ID, resample_24k_to_16k

VERSION = 'arabic-ctc-v1'
MODEL_REVISION = 'af46c2d8531b8dcbb5e23b952f739b372c2e5d2d'
MAX_PCM_BYTES = 180 * INPUT_SAMPLE_RATE * 2
MAX_BODY = MAX_PCM_BYTES * 4 // 3 + 128 * 1024


def word_cues(engine, pcm, lines):
    """Apply the pilot's frame center and weakest-base-letter evidence threshold."""
    by_line = [line.split() for line in lines]
    words = [word for line in by_line for word in line]
    target, positions = engine._encode(words)
    samples = np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768
    waveform = resample_24k_to_16k(samples)
    torch = engine.torch
    inputs = engine.processor(waveform, sampling_rate=16000, return_tensors='pt').input_values
    with torch.inference_mode():
        emissions = torch.log_softmax(engine.model(inputs).logits[0], dim=-1).cpu()
    path = engine._force_align(emissions, target)
    marks = [None] * len(words)
    starts = [None] * len(words)
    duration = len(samples) / INPUT_SAMPLE_RATE
    for index, word, begin, end in positions:
        frames = torch.where((path >= 1 + 2 * begin) & (path <= 2 * end - 1))[0]
        if not len(frames):
            continue
        start = round((int(frames[0]) * 320 + 200) / 16000, 3)
        end_time = round((int(frames[-1]) * 320 + 520) / 16000, 3)
        starts[index] = start
        letters = [ch for ch in word if ch in engine.vocabulary and ch != '|']
        evidence = []
        for letter, ch in enumerate(letters, start=begin):
            if unicodedata.category(ch).startswith('L'):
                scores = emissions[path == 1 + 2 * letter, target[letter]]
                evidence.append(float(scores.max().exp()) if len(scores) else 0)
        if round(min(evidence, default=0), 3) >= 0.01 and end_time <= duration + 0.025:
            marks[index] = start

    line_starts = []
    word_starts = []
    offset = 0
    for tokens in by_line:
        end = offset + len(tokens)
        start = next((cue for cue in starts[offset:end] if cue is not None), None)
        line_starts.append(start if offset else 0)
        word_starts.append(marks[offset:end])
        offset = end
    return {'version': VERSION, 'lineStarts': line_starts, 'wordStarts': word_starts}


class Handler(BaseHTTPRequestHandler):
    def __init__(self, *args, engine, token, slot, **kwargs):
        self.engine = engine
        self.token = token
        self.slot = slot
        super().__init__(*args, **kwargs)

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def send_json(self, status, result):
        body = json.dumps(result).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.send_json(200 if self.path == '/health' else 404, {'version': VERSION})

    def do_POST(self):
        if self.path != '/align':
            return self.send_json(404, {'error': 'Unknown route'})
        authorization = self.headers.get('Authorization', '').encode()
        if not compare_digest(authorization, self.token):
            return self.send_json(401, {'error': 'Unauthorized'})
        try:
            length = int(self.headers.get('Content-Length', 0))
        except ValueError:
            length = 0
        if not 0 < length <= MAX_BODY:
            return self.send_json(413, {'error': 'Invalid request size'})
        if not self.slot.acquire(blocking=False):
            return self.send_json(503, {'error': 'Aligner busy'})
        try:
            try:
                payload = json.loads(self.rfile.read(length))
                lines = payload['lines']
                pcm = base64.b64decode(payload['pcm'], validate=True)
                if (payload['version'] != VERSION or not isinstance(lines, list) or not lines or
                    not all(isinstance(line, str) and line.split() for line in lines) or
                    not 0 < len(pcm) <= MAX_PCM_BYTES or len(pcm) % 2):
                    raise ValueError('Invalid audio or text')
                if sum(map(len, lines)) > 12_000:
                    raise ValueError('Text is too long')
                result = word_cues(self.engine, pcm, lines)
            except (KeyError, TypeError, ValueError, binascii.Error):
                return self.send_json(422, {'error': 'Unable to align this take'})
            self.send_json(200, result)
        finally:
            self.slot.release()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=int(os.environ.get('PORT', '8086')))
    args = parser.parse_args()
    token = os.environ.get('RECITATION_ALIGNER_TOKEN')
    if not token:
        parser.error('Set RECITATION_ALIGNER_TOKEN')
    import torch
    torch.set_num_threads(int(os.environ.get('CTC_THREADS', '4')))
    model = os.environ.get('CTC_MODEL')
    if not model:
        from huggingface_hub import snapshot_download
        model = snapshot_download(
            MODEL_ID, revision=MODEL_REVISION,
            allow_patterns=['config.json', 'preprocessor_config.json', 'pytorch_model.bin',
                            'special_tokens_map.json', 'vocab.json'],
        )
    engine = ArabicCtcEngine(model)
    handler = partial(Handler, engine=engine, token=f'Bearer {token}'.encode(), slot=Lock())
    ThreadingHTTPServer((args.host, args.port), handler).serve_forever()


if __name__ == '__main__':
    main()
