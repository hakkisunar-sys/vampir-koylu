"""Real SQLite + REST/WebSocket tests; no external services required."""
import sys
import asyncio
from pathlib import Path
from contextlib import ExitStack
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from persistence import GameStore

@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(server, 'store', GameStore(tmp_path / 'game.sqlite3'))
    with TestClient(server.app) as value:
        yield value
    server.rooms.clear()

def create(client, name='Host'):
    response = client.post('/api/rooms', json={'host_name': name})
    assert response.status_code == 200
    return response.json()

def join(client, code, name):
    response = client.post(f'/api/rooms/{code}/join', json={'name': name})
    assert response.status_code == 200
    return response.json()

def connect(stack, client, person):
    socket = stack.enter_context(client.websocket_connect(f'/api/ws/{person["code"]}?player_id={person["player_id"]}'))
    socket.send_json({'type': 'authenticate', 'token': person['session_token']})
    assert socket.receive_json()['type'] == 'state'
    return socket

def until(socket, predicate):
    for _ in range(100):
        message = socket.receive_json()
        if message['type'] == 'state' and predicate(message['payload']):
            return message['payload']
    raise AssertionError('Expected state not received')

def test_six_players_private_roles(client):
    assert client.get('/api/').json()['ok']
    assert client.post('/api/rooms', json={'host_name': ' '}).status_code == 400
    host = create(client)
    people = [host] + [join(client, host['code'], f'P{i}') for i in range(5)]
    assert client.post(f'/api/rooms/{host["code"]}/join', json={'name': 'P0'}).status_code == 400
    with ExitStack() as stack:
        sockets = [connect(stack, client, person) for person in people]
        sockets[0].send_json({'type': 'start_game'})
        for person, socket in zip(people, sockets):
            state = until(socket, lambda st: st['phase'] == 'night')
            assert state['my_role']
            assert all((p['role'] is not None) == (p['id'] == person['player_id']) for p in state['players'])
    public = client.get(f'/api/rooms/{host["code"]}').json()
    assert all(p['role'] is None for p in public['players'])
    assert 'token' not in str(public)
    assert client.post(f'/api/rooms/{host["code"]}/join', json={'name': 'Late'}).status_code == 400

@pytest.mark.parametrize('message', [{'type': 'start_game'}, {'type': 'authenticate', 'token': 'wrong'}, {'type': 'authenticate', 'token': None}])
def test_impersonation_rejected_without_disconnecting_owner(client, message):
    host = create(client)
    with ExitStack() as stack:
        owner = connect(stack, client, host)
        with client.websocket_connect(f'/api/ws/{host["code"]}?player_id={host["player_id"]}') as attacker:
            attacker.send_json(message)
            with pytest.raises(WebSocketDisconnect) as error:
                attacker.receive_json()
            assert error.value.code == 4401
        owner.send_json({'type': 'update_config', 'payload': {'vampir': 1}})
        assert until(owner, lambda st: st['role_config']['vampir'] == 1)

def test_origin_rejected(client):
    host = create(client)
    with client.websocket_connect(f'/api/ws/{host["code"]}?player_id={host["player_id"]}', headers={'origin': 'https://other.example'}) as socket:
        with pytest.raises(WebSocketDisconnect) as error:
            socket.receive_json()
        assert error.value.code == 4403

def test_restart_restores_actions_tokens_and_reconnect(client):
    host = create(client)
    room = server.rooms[host['code']]
    for i in range(5): join(client, host['code'], f'P{i}')
    server.assign_roles(room)
    room.phase = 'night'
    room.day_number = 2
    room.night_actions[host['player_id']] = {'action': 'sleep', 'target_id': None}
    room.votes = {host['player_id']: 'skip'}
    room.falci_results = {host['player_id']: {'target': 'koylu'}}
    server.save_room(room)
    original = server.room_snapshot(room)
    assert host['session_token'] not in Path(server.store.path).read_bytes().decode(errors='ignore')
    # New connection/store instance and lifecycle simulate a process restart.
    server.store = GameStore(server.store.path)
    asyncio.run(server.restore_rooms())
    restored = server.rooms[host['code']]
    assert restored.phase == 'night' and restored.day_number == 2
    for key in ['night_actions', 'votes', 'falci_results', 'token_hashes']:
        assert server.room_snapshot(restored)[key] == original[key]
    assert not any(p.connected for p in restored.players.values())
    with ExitStack() as stack:
        socket = connect(stack, client, host)
        assert until(socket, lambda st: st['phase'] == 'night')['my_action_done']

def test_lobby_survives_disconnect(client):
    host = create(client)
    with ExitStack() as stack: connect(stack, client, host)
    assert client.get(f'/api/rooms/{host["code"]}').status_code == 200
    with ExitStack() as stack: connect(stack, client, host)

def test_history_is_durable_and_idempotent(client):
    host = create(client)
    room = server.rooms[host['code']]
    room.phase = 'ended'
    room.winner = 'koyluler'
    server.save_room(room)
    server.save_room(room)
    server.store = GameStore(server.store.path)
    history = client.get('/api/history').json()
    assert len(history) == 1 and history[0]['winner'] == 'koyluler'
    assert 'token' not in str(history)

def test_negative_roles_rejected(client):
    with pytest.raises(ValueError): server.RoleConfig(vampir=1, doktor=-1)

def test_all_doctors_can_save(client):
    host = create(client)
    room = server.rooms[host['code']]
    for i in range(5): join(client, host['code'], f'P{i}')
    players = list(room.players.values())
    for p, role in zip(players, ['vampir','doktor','doktor','koylu','koylu','koylu']): p.role = role
    room.phase = 'night'
    room.night_actions = {
        players[0].id: {'action':'kill', 'target_id':players[3].id},
        players[1].id: {'action':'save', 'target_id':players[3].id},
        players[2].id: {'action':'save', 'target_id':players[4].id},
    }
    asyncio.run(server.resolve_night(room))
    assert players[3].alive

def test_online_backup_and_import(client, tmp_path):
    import json
    from backup import backup
    from import_history import read_games
    host = create(client)
    destination = tmp_path / 'backup.sqlite3'
    backup(server.store.path, destination)
    copied = GameStore(destination)
    assert copied.load_rooms()[0]['code'] == host['code']
    with pytest.raises(ValueError): backup(server.store.path, destination)
    source = tmp_path / 'history.json'
    source.write_text(json.dumps([{'id':'old', 'ended_at':'2026-01-01T00:00:00Z', 'code':'OLD01', 'players':[], 'events':[], 'winner':'koyluler'}]))
    games = read_games(source)
    server.store.import_history(games)
    server.store.import_history(games)
    assert len(server.store.history(20)) == 1

def test_game_completion_records_history(client):
    host = create(client)
    room = server.rooms[host['code']]
    for i in range(5): join(client, host['code'], f'P{i}')
    players = list(room.players.values())
    for i, player in enumerate(players): player.role = 'vampir' if i == 0 else 'koylu'
    room.phase = 'voting'
    room.votes = {p.id: players[0].id for p in players}
    asyncio.run(server.resolve_voting(room))
    assert room.phase == 'ended' and room.winner == 'koyluler'
    assert client.get('/api/history').json()[0]['winner'] == 'koyluler'
    asyncio.run(server.restore_rooms())
    restored = server.rooms[host['code']]
    assert restored.phase == 'ended' and restored.winner == 'koyluler'
