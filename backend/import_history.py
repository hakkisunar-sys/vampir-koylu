"""Import an explicitly exported MongoDB games JSON/JSONL file; never reads Emergent."""
import json
import os
import sys
from pathlib import Path
from persistence import GameStore


def read_games(path):
    text = Path(path).read_text(encoding="utf-8-sig")
    games = json.loads(text) if text.lstrip().startswith("[") else [json.loads(line) for line in text.splitlines() if line.strip()]
    for game in games:
        if not isinstance(game, dict): raise ValueError("Every game must be an object")
        game.pop("_id", None)
        for key in ("id", "ended_at", "code"):
            if not isinstance(game.get(key), str) or not game[key]:
                raise ValueError("Each game needs string id, ended_at and code fields")
        if not isinstance(game.get("players"), list) or not isinstance(game.get("events"), list):
            raise ValueError("Each game needs players and events lists")
        if "token_hashes" in game or "session_token" in game:
            raise ValueError("Only completed game history may be imported")
    return games

if __name__ == "__main__":
    if len(sys.argv) != 2: raise SystemExit("Usage: python import_history.py games.json")
    games = read_games(sys.argv[1])
    store = GameStore(os.environ.get("DATABASE_PATH", "data/game.sqlite3"))
    store.import_history(games)
    print(f"Processed {len(games)} games; duplicate IDs were skipped")
