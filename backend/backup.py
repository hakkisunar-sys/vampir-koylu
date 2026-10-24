"""Consistent online backup; unlike copying a live WAL database file."""
import os
import sqlite3
import sys
from pathlib import Path


def backup(source, destination):
    destination = Path(destination)
    if destination.exists():
        raise ValueError("Destination already exists; choose a new backup name")
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Read-only prevents silently backing up a nonexistent, empty database.
    src = sqlite3.connect(Path(source).resolve().as_uri() + "?mode=ro", uri=True)
    dst = sqlite3.connect(destination)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()

if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python backup.py /path/to/new-backup.sqlite3")
    backup(os.environ.get("DATABASE_PATH", "data/game.sqlite3"), sys.argv[1])
    print("Backup complete")
