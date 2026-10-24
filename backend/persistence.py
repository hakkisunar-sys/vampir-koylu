"""Small single-server SQLite store. No external service or credentials required."""
import json
import sqlite3
from pathlib import Path


class GameStore:
    def __init__(self, path):
        self.path = str(path)
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as conn:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, payload TEXT NOT NULL)")
            conn.execute("CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, ended_at TEXT NOT NULL, payload TEXT NOT NULL)")

    def connect(self):
        return sqlite3.connect(self.path, timeout=10)

    def save(self, snapshot, history=None):
        # Snapshot and completed history commit together, before clients see state.
        with self.connect() as conn:
            conn.execute("INSERT OR REPLACE INTO rooms VALUES (?, ?)",
                         (snapshot["code"], json.dumps(snapshot, ensure_ascii=False)))
            if history:
                conn.execute("INSERT OR IGNORE INTO games VALUES (?, ?, ?)",
                             (history["id"], history["ended_at"], json.dumps(history, ensure_ascii=False)))

    def load_rooms(self):
        with self.connect() as conn:
            return [json.loads(row[0]) for row in conn.execute("SELECT payload FROM rooms")]

    def history(self, limit):
        with self.connect() as conn:
            return [json.loads(row[0]) for row in conn.execute(
                "SELECT payload FROM games ORDER BY ended_at DESC LIMIT ?", (limit,))]

    def import_history(self, games):
        with self.connect() as conn:
            for game in games:
                conn.execute("INSERT OR IGNORE INTO games VALUES (?, ?, ?)",
                             (game["id"], game["ended_at"], json.dumps(game, ensure_ascii=False)))
