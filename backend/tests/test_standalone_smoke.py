"""Standalone smoke tests: no Emergent service or live MongoDB required."""
import os
import sys
from pathlib import Path
from contextlib import ExitStack
os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "vampir_test")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
import server

def test_local_room_and_private_roles():
    server.rooms.clear()
    with TestClient(server.app) as client:
        assert client.get("/api/").json()["ok"] is True
        assert client.post("/api/rooms", json={"host_name": " "}).status_code == 400
        host = client.post("/api/rooms", json={"host_name": "Host"}).json()
        code = host["code"]
        players = [host["player_id"]]
        for i in range(5):
            response = client.post(f"/api/rooms/{code}/join", json={"name": f"Player{i}"})
            assert response.status_code == 200
            players.append(response.json()["player_id"])
        assert client.post(f"/api/rooms/{code}/join", json={"name": "Player0"}).status_code == 400
        with ExitStack() as stack:
            sockets = [stack.enter_context(client.websocket_connect(f"/api/ws/{code}?player_id={pid}")) for pid in players]
            sockets[0].send_json({"type": "start_game"})
            for pid, socket in zip(players, sockets):
                while True:
                    message = socket.receive_json()
                    state = message.get("payload", {})
                    if state.get("phase") == "night":
                        break
                assert state["my_role"] is not None
                for player in state["players"]:
                    assert (player["role"] is not None) == (player["id"] == pid)
            public = client.get(f"/api/rooms/{code}").json()
            assert all(p["role"] is None for p in public["players"])
            assert client.post(f"/api/rooms/{code}/join", json={"name": "Late"}).status_code == 400
    server.rooms.clear()
