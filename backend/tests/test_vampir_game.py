"""Backend tests for Vampir Köylü multiplayer game."""
import os
import json
import asyncio
import pytest
import requests
import websockets

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://127.0.0.1:8000").rstrip("/")
WS_URL = BASE_URL.replace("https://", "wss://").replace("http://", "ws://")


# ---------- REST tests ----------
class TestRest:
    def test_root(self):
        r = requests.get(f"{BASE_URL}/api/")
        assert r.status_code == 200
        assert r.json().get("ok") is True

    def test_create_room(self):
        r = requests.post(f"{BASE_URL}/api/rooms", json={"host_name": "TEST_Host", "host_is_narrator": False})
        assert r.status_code == 200, r.text
        data = r.json()
        assert "code" in data and "player_id" in data
        assert len(data["code"]) == 5

    def test_create_room_empty_name(self):
        r = requests.post(f"{BASE_URL}/api/rooms", json={"host_name": "  "})
        assert r.status_code == 400

    def test_join_room_flow(self):
        r = requests.post(f"{BASE_URL}/api/rooms", json={"host_name": "TEST_HostJ"})
        code = r.json()["code"]

        r2 = requests.post(f"{BASE_URL}/api/rooms/{code}/join", json={"name": "TEST_P2"})
        assert r2.status_code == 200, r2.text
        assert r2.json()["code"] == code

        # GET state shows 2 players
        r3 = requests.get(f"{BASE_URL}/api/rooms/{code}")
        assert r3.status_code == 200
        state = r3.json()
        assert len(state["players"]) == 2
        assert state["phase"] == "lobby"

    def test_join_unknown_room(self):
        r = requests.post(f"{BASE_URL}/api/rooms/ZZZZZ/join", json={"name": "x"})
        assert r.status_code == 404

    def test_join_duplicate_name(self):
        r = requests.post(f"{BASE_URL}/api/rooms", json={"host_name": "TEST_Dup"})
        code = r.json()["code"]
        r2 = requests.post(f"{BASE_URL}/api/rooms/{code}/join", json={"name": "TEST_Dup"})
        assert r2.status_code == 400

    def test_history(self):
        r = requests.get(f"{BASE_URL}/api/history")
        assert r.status_code == 200
        assert isinstance(r.json(), list)


# ---------- WebSocket / full game tests ----------
async def _ws_connect(code, pid, token):
    url = f"{WS_URL}/api/ws/{code}?player_id={pid}"
    ws = await websockets.connect(url, max_size=2**22)
    await ws.send(json.dumps({"type": "authenticate", "token": token}))
    return ws


async def _recv_state(ws, timeout=5):
    """Receive messages, return the latest state payload."""
    state = None
    try:
        while True:
            raw = await asyncio.wait_for(ws.recv(), timeout=timeout)
            msg = json.loads(raw)
            if msg.get("type") == "state":
                state = msg["payload"]
                return state
    except asyncio.TimeoutError:
        return state


async def _drain_until(ws, predicate, timeout=10):
    """Receive until predicate(state) is true."""
    state = None
    deadline = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < deadline:
        try:
            raw = await asyncio.wait_for(ws.recv(), timeout=deadline - asyncio.get_event_loop().time())
            msg = json.loads(raw)
            if msg.get("type") == "state":
                state = msg["payload"]
                if predicate(state):
                    return state
        except asyncio.TimeoutError:
            break
    return state


@pytest.mark.asyncio
async def test_full_game_flow():
    """End-to-end: 6 players, start, night, day, vote, until end."""
    # Create room with host as narrator-FALSE so host is a player
    r = requests.post(f"{BASE_URL}/api/rooms", json={"host_name": "TEST_Host", "host_is_narrator": False})
    assert r.status_code == 200
    code = r.json()["code"]
    host_id = r.json()["player_id"]

    # Join 5 more players (total 6)
    pids = [host_id]
    tokens = {host_id: r.json()["session_token"]}
    for i in range(5):
        rr = requests.post(f"{BASE_URL}/api/rooms/{code}/join", json={"name": f"TEST_P{i+1}"})
        assert rr.status_code == 200, rr.text
        pids.append(rr.json()["player_id"])
        tokens[pids[-1]] = rr.json()["session_token"]

    # Connect all via WS
    wss = []
    for pid in pids:
        ws = await _ws_connect(code, pid, tokens[pid])
        wss.append(ws)
        await _recv_state(ws, timeout=3)

    # Host updates config: 2 vampires, 1 doktor, 0 falci, 0 avci -> 3 koylu
    await wss[0].send(json.dumps({"type": "update_config", "payload": {"vampir": 2, "doktor": 1, "falci": 0, "avci": 0}}))
    await asyncio.sleep(0.5)

    # Drain
    for ws in wss:
        await _recv_state(ws, timeout=2)

    # Host starts game
    await wss[0].send(json.dumps({"type": "start_game", "payload": {}}))

    states = []
    for ws in wss:
        s = await _drain_until(ws, lambda st: st.get("phase") == "night", timeout=5)
        states.append(s)

    assert all(s and s["phase"] == "night" for s in states), f"Not all in night phase: {[s and s.get('phase') for s in states]}"

    # Each player has a role
    roles = [s["my_role"] for s in states]
    assert all(roles), f"Some players missing role: {roles}"
    vamp_count = roles.count("vampir")
    assert vamp_count == 2, f"Expected 2 vampires, got {vamp_count}"

    # Submit night actions
    # Find vampire indices and non-vampire alive target
    vamp_idxs = [i for i, r in enumerate(roles) if r == "vampir"]
    doktor_idx = roles.index("doktor")
    village_idxs = [i for i, r in enumerate(roles) if r not in ("vampir",)]
    target_idx = [i for i in village_idxs if i != doktor_idx][0]
    target_pid = pids[target_idx]

    for vi in vamp_idxs:
        await wss[vi].send(json.dumps({"type": "night_action", "payload": {"action": "kill", "target_id": target_pid}}))
    # Doctor saves someone else
    await wss[doktor_idx].send(json.dumps({"type": "night_action", "payload": {"action": "save", "target_id": pids[doktor_idx]}}))
    # Villagers sleep
    for i, r in enumerate(roles):
        if r in ("koylu", "avci"):
            await wss[i].send(json.dumps({"type": "night_action", "payload": {"action": "sleep"}}))

    # Wait for day phase
    day_state = await _drain_until(wss[0], lambda st: st.get("phase") in ("day", "ended"), timeout=8)
    assert day_state is not None, "No state after night"
    assert day_state["phase"] in ("day", "ended"), f"Expected day/ended, got {day_state['phase']}"

    if day_state["phase"] == "day":
        # Host starts voting
        await wss[0].send(json.dumps({"type": "start_voting", "payload": {}}))
        vote_state = await _drain_until(wss[0], lambda st: st.get("phase") == "voting", timeout=5)
        assert vote_state and vote_state["phase"] == "voting"

        # All alive vote for skip
        alive_ids = [p["id"] for p in vote_state["players"] if p["alive"] and not p["is_narrator"]]
        for i, pid in enumerate(pids):
            if pid in alive_ids:
                await wss[i].send(json.dumps({"type": "vote", "payload": {"target_id": "skip"}}))

        post_vote = await _drain_until(wss[0], lambda st: st.get("phase") in ("night", "ended"), timeout=8)
        assert post_vote is not None
        assert post_vote["phase"] in ("night", "ended")

    # Cleanup
    for ws in wss:
        try:
            await ws.close()
        except Exception:
            pass


@pytest.mark.asyncio
async def test_start_game_insufficient_players():
    r = requests.post(f"{BASE_URL}/api/rooms", json={"host_name": "TEST_Few"})
    code = r.json()["code"]
    host_id = r.json()["player_id"]

    ws = await _ws_connect(code, host_id, r.json()["session_token"])
    await _recv_state(ws, timeout=2)
    await ws.send(json.dumps({"type": "start_game", "payload": {}}))

    # Expect an error message, not state change to night
    got_error = False
    try:
        for _ in range(5):
            raw = await asyncio.wait_for(ws.recv(), timeout=3)
            msg = json.loads(raw)
            if msg.get("type") == "error":
                got_error = True
                break
            if msg.get("type") == "state" and msg["payload"].get("phase") == "night":
                break
    except asyncio.TimeoutError:
        pass

    assert got_error, "Should have received error for insufficient players"
    await ws.close()

@pytest.fixture(scope="module", autouse=True)
def live_backend(tmp_path_factory):
    """Start an isolated local server unless an explicit remote test URL is set."""
    global BASE_URL, WS_URL
    if os.environ.get("EXPO_PUBLIC_BACKEND_URL"):
        yield None
        return
    import socket
    import subprocess
    import sys
    import time
    from pathlib import Path
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    BASE_URL = f"http://127.0.0.1:{port}"
    WS_URL = BASE_URL.replace("http://", "ws://")
    env = {**os.environ, "DATABASE_PATH": str(tmp_path_factory.mktemp("live") / "game.sqlite3")}
    process = None
    def start():
        nonlocal process
        process = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", str(port)],
            cwd=Path(__file__).resolve().parents[1], env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for _ in range(100):
            try:
                if requests.get(BASE_URL + "/api/", timeout=0.2).status_code == 200: return
            except requests.RequestException: pass
            if process.poll() is not None: raise RuntimeError("Test server failed to start")
            time.sleep(0.05)
        raise RuntimeError("Test server readiness timeout")
    def restart():
        process.terminate()
        process.wait(timeout=10)
        start()
    try:
        start()
        yield restart
    finally:
        if process and process.poll() is None:
            process.terminate()
            process.wait(timeout=10)


@pytest.mark.asyncio
async def test_real_process_restart(live_backend):
    if live_backend is None:
        pytest.skip("Never restart an external server")
    person = requests.post(BASE_URL + "/api/rooms", json={"host_name":"Restart"}).json()
    ws = await _ws_connect(person["code"], person["player_id"], person["session_token"])
    await _recv_state(ws)
    await ws.send(json.dumps({"type":"update_config", "payload":{"vampir":1, "falci":0}}))
    assert await _drain_until(ws, lambda st: st["role_config"]["vampir"] == 1)
    await ws.close()
    live_backend()
    ws = await _ws_connect(person["code"], person["player_id"], person["session_token"])
    state = await _recv_state(ws)
    assert state["role_config"]["vampir"] == 1
    assert state["host_id"] == person["player_id"]
    await ws.close()
