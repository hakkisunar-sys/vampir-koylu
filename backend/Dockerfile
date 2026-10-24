FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd --create-home game && mkdir /data && chown game:game /data
COPY --chown=game:game server.py persistence.py backup.py import_history.py ./
ENV DATABASE_PATH=/data/game.sqlite3
USER game
EXPOSE 8000
# In-memory live connections require exactly one worker/instance.
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--ws-max-size", "16384"]
