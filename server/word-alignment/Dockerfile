FROM python:3.12-slim
WORKDIR /app
COPY server/word-alignment/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.15.0 \
    && pip install --no-cache-dir -r /tmp/requirements.txt
COPY archive/investigations/live-word-sync-poc/ctc-worker/worker.py archive/investigations/live-word-sync-poc/ctc-worker/worker.py
COPY server/word-alignment/service.py server/word-alignment/service.py
ENV PYTHONUNBUFFERED=1 PORT=8086
CMD ["python", "server/word-alignment/service.py", "--host", "0.0.0.0"]
