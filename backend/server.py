from fastapi import FastAPI, APIRouter, WebSocket, WebSocketDisconnect, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from persistence import GameStore
import secrets
import hashlib
import hmac
import json
import os
import random
import string
import asyncio
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import Dict, List, Optional, Set
from datetime import datetime, timezone
import uuid

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

store = GameStore(os.environ.get("DATABASE_PATH", str(ROOT_DIR / "data" / "game.sqlite3")))

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("vampir")

# ---------- Game constants ----------
ROLE_VAMPIR = "vampir"
ROLE_KOYLU = "koylu"
ROLE_DOKTOR = "doktor"
ROLE_FALCI = "falci"
ROLE_AVCI = "avci"

ROLE_LABELS = {
    ROLE_VAMPIR: "Vampir",
    ROLE_KOYLU: "Köylü",
    ROLE_DOKTOR: "Doktor",
    ROLE_FALCI: "Falcı",
    ROLE_AVCI: "Avcı",
}

PHASE_LOBBY = "lobby"
PHASE_NIGHT = "night"
PHASE_DAY = "day"
PHASE_VOTING = "voting"
PHASE_ENDED = "ended"

# ---------- Models ----------
class Player(BaseModel):
    id: str
    name: str
    is_host: bool = False
    is_narrator: bool = False
    role: Optional[str] = None
    alive: bool = True
    connected: bool = True

class RoleConfig(BaseModel):
    vampir: int = Field(default=2, ge=1, le=15)
    doktor: int = Field(default=1, ge=0, le=15)
    falci: int = Field(default=1, ge=0, le=15)
    avci: int = Field(default=0, ge=0, le=15)
    # remaining -> koylu

class CreateRoomBody(BaseModel):
    host_name: str
    host_is_narrator: bool = False

class JoinRoomBody(BaseModel):
    name: str

# ---------- Connection / Room Manager ----------
class Room:
    def __init__(self, code: str, host_id: str):
        self.code = code
        self.host_id = host_id
        self.token_hashes: Dict[str, str] = {}
        self.lock = asyncio.Lock()
        self.players: Dict[str, Player] = {}
        self.role_config = RoleConfig()
        self.phase = PHASE_LOBBY
        self.day_number = 0
        self.connections: Dict[str, WebSocket] = {}  # player_id -> ws
        # Night actions for current night
        self.night_actions: Dict[str, Dict] = {}  # actor_id -> {action, target_id}
        # Day votes
        self.votes: Dict[str, str] = {}  # voter_id -> target_id
        # Chat history
        self.chat: List[Dict] = []
        # Event log shown to all
        self.events: List[str] = []
        self.winner: Optional[str] = None
        self.created_at = datetime.now(timezone.utc)
        # Falci investigation results: player_id -> {target_id: role}
        self.falci_results: Dict[str, Dict[str, str]] = {}

    def alive_players(self) -> List[Player]:
        return [p for p in self.players.values() if p.alive and not p.is_narrator]

    def alive_by_role(self, role: str) -> List[Player]:
        return [p for p in self.alive_players() if p.role == role]

    def public_state(self, viewer_id: Optional[str] = None) -> dict:
        viewer = self.players.get(viewer_id) if viewer_id else None
        players_public = []
        for p in self.players.values():
            entry = {
                "id": p.id,
                "name": p.name,
                "is_host": p.is_host,
                "is_narrator": p.is_narrator,
                "alive": p.alive,
                "connected": p.connected,
                "role": None,
            }
            # Reveal role if: viewer is narrator, viewer is the same player, game ended, or player is dead
            if viewer:
                if viewer.is_narrator or viewer.id == p.id or self.phase == PHASE_ENDED or not p.alive:
                    entry["role"] = p.role
            players_public.append(entry)

        # Vote tally (only show during voting phase)
        vote_tally = {}
        if self.phase == PHASE_VOTING:
            for target in self.votes.values():
                vote_tally[target] = vote_tally.get(target, 0) + 1

        # Personal info
        my_role = None
        my_action_done = False
        my_falci_results = []
        if viewer:
            my_role = viewer.role
            my_action_done = viewer.id in self.night_actions
            if viewer.role == ROLE_FALCI:
                my_falci_results = [
                    {"target_id": tid, "target_name": self.players[tid].name if tid in self.players else "?", "role": role}
                    for tid, role in self.falci_results.get(viewer.id, {}).items()
                ]

        return {
            "code": self.code,
            "phase": self.phase,
            "day_number": self.day_number,
            "host_id": self.host_id,
            "players": players_public,
            "role_config": self.role_config.model_dump(),
            "events": self.events[-30:],
            "winner": self.winner,
            "vote_tally": vote_tally,
            "my_role": my_role,
            "my_action_done": my_action_done,
            "my_falci_results": my_falci_results,
            "my_vote": self.votes.get(viewer_id) if viewer_id else None,
        }


rooms: Dict[str, Room] = {}
rooms_lock = asyncio.Lock()


def gen_code() -> str:
    while True:
        code = "".join(random.choices(string.ascii_uppercase + string.digits, k=5))
        if code not in rooms:
            return code


async def broadcast(room: Room):
    """Send personalized state to each connected player."""
    save_room(room)
    dead = []
    for pid, ws in list(room.connections.items()):
        try:
            await ws.send_json({"type": "state", "payload": room.public_state(pid)})
        except Exception:
            dead.append(pid)
    for pid in dead:
        room.connections.pop(pid, None)
        if pid in room.players:
            room.players[pid].connected = False


# ---------- Game logic ----------
def assign_roles(room: Room) -> Optional[str]:
    """Assign roles to non-narrator players based on role_config. Return error string or None."""
    players = [p for p in room.players.values() if not p.is_narrator]
    n = len(players)
    cfg = room.role_config
    special_total = cfg.vampir + cfg.doktor + cfg.falci + cfg.avci
    if special_total > n:
        return f"Çok fazla özel rol seçildi ({special_total}) ama sadece {n} oyuncu var."
    if cfg.vampir < 1:
        return "En az 1 vampir olmalı."
    if cfg.vampir >= n:
        return "Vampir sayısı oyuncu sayısından az olmalı."

    role_pool = (
        [ROLE_VAMPIR] * cfg.vampir
        + [ROLE_DOKTOR] * cfg.doktor
        + [ROLE_FALCI] * cfg.falci
        + [ROLE_AVCI] * cfg.avci
    )
    role_pool += [ROLE_KOYLU] * (n - len(role_pool))
    random.shuffle(role_pool)
    random.shuffle(players)
    for p, r in zip(players, role_pool):
        p.role = r
        p.alive = True
    return None


def check_win(room: Room) -> Optional[str]:
    vampires = [p for p in room.alive_players() if p.role == ROLE_VAMPIR]
    villagers = [p for p in room.alive_players() if p.role != ROLE_VAMPIR]
    if len(vampires) == 0:
        return "koyluler"
    if len(vampires) >= len(villagers):
        return "vampirler"
    return None


async def resolve_night(room: Room):
    """Resolve night actions, transition to day."""
    # Find vampire target (majority vampire vote, else random)
    vampire_targets: Dict[str, int] = {}
    for actor_id, action in room.night_actions.items():
        actor = room.players.get(actor_id)
        if actor and actor.role == ROLE_VAMPIR and action.get("action") == "kill":
            tid = action.get("target_id")
            if tid:
                vampire_targets[tid] = vampire_targets.get(tid, 0) + 1

    vampire_kill_target = None
    if vampire_targets:
        max_votes = max(vampire_targets.values())
        top = [tid for tid, v in vampire_targets.items() if v == max_votes]
        vampire_kill_target = random.choice(top)

    # Doctor saves
    doctor_saves = set()
    for actor_id, action in room.night_actions.items():
        actor = room.players.get(actor_id)
        if actor and actor.role == ROLE_DOKTOR and action.get("action") == "save":
            doctor_saves.add(action.get("target_id"))

    # Falci investigates
    for actor_id, action in room.night_actions.items():
        actor = room.players.get(actor_id)
        if actor and actor.role == ROLE_FALCI and action.get("action") == "investigate":
            tid = action.get("target_id")
            if tid and tid in room.players:
                room.falci_results.setdefault(actor_id, {})[tid] = room.players[tid].role or ROLE_KOYLU

    # Apply kill
    if vampire_kill_target and vampire_kill_target not in doctor_saves:
        target = room.players.get(vampire_kill_target)
        if target and target.alive:
            target.alive = False
            room.events.append(f"🌙 Gece {room.day_number}: {target.name} vampirler tarafından öldürüldü.")
    else:
        if vampire_kill_target and vampire_kill_target in doctor_saves:
            room.events.append(f"🌙 Gece {room.day_number}: Doktor bir canı kurtardı. Kimse ölmedi.")
        else:
            room.events.append(f"🌙 Gece {room.day_number}: Bu gece kimse ölmedi.")

    room.night_actions = {}

    winner = check_win(room)
    if winner:
        room.phase = PHASE_ENDED
        room.winner = winner
        await persist_game(room)
        return

    room.phase = PHASE_DAY


async def resolve_voting(room: Room):
    """Tally votes, eliminate highest, handle Avci revenge, transition to night."""
    tally: Dict[str, int] = {}
    for voter, target in room.votes.items():
        if target == "skip":
            continue
        tally[target] = tally.get(target, 0) + 1

    eliminated_id = None
    if tally:
        max_v = max(tally.values())
        top = [tid for tid, v in tally.items() if v == max_v]
        if len(top) == 1:
            eliminated_id = top[0]

    if eliminated_id:
        target = room.players.get(eliminated_id)
        if target and target.alive:
            target.alive = False
            role_label = ROLE_LABELS.get(target.role or "", "?")
            room.events.append(f"🔥 Gün {room.day_number}: {target.name} köylüler tarafından asıldı. (Rolü: {role_label})")
            # Avci revenge: if eliminated player is Avci, allow them to kill someone (random alive non-self for simplicity)
            if target.role == ROLE_AVCI:
                possible = [p for p in room.alive_players() if p.id != target.id]
                if possible:
                    revenge = random.choice(possible)
                    revenge.alive = False
                    room.events.append(f"🏹 Avcı son nefesinde {revenge.name}'yi yanında götürdü. (Rolü: {ROLE_LABELS.get(revenge.role or '', '?')})")
    else:
        room.events.append(f"🔥 Gün {room.day_number}: Köy karar veremedi. Kimse asılmadı.")

    room.votes = {}

    winner = check_win(room)
    if winner:
        room.phase = PHASE_ENDED
        room.winner = winner
        await persist_game(room)
        return

    room.day_number += 1
    room.phase = PHASE_NIGHT


def room_snapshot(room: Room):
    return {
        "code": room.code, "host_id": room.host_id,
        "players": {pid: p.model_dump() for pid, p in room.players.items()},
        "token_hashes": room.token_hashes,
        "role_config": room.role_config.model_dump(),
        "phase": room.phase, "day_number": room.day_number,
        "night_actions": room.night_actions, "votes": room.votes,
        "chat": room.chat[-100:], "events": room.events,
        "winner": room.winner, "created_at": room.created_at.isoformat(),
        "falci_results": room.falci_results,
    }


def save_room(room: Room):
    snapshot = room_snapshot(room)
    history = None
    if room.phase == PHASE_ENDED:
        history = {
            "id": room.code + ":" + room.created_at.isoformat(),
            "code": room.code, "winner": room.winner, "day_number": room.day_number,
            "players": [{"name": p.name, "role": p.role, "alive": p.alive,
                         "is_narrator": p.is_narrator} for p in room.players.values()],
            "events": room.events, "created_at": room.created_at.isoformat(),
            "ended_at": datetime.now(timezone.utc).isoformat(),
        }
    store.save(snapshot, history)


async def persist_game(room: Room):
    save_room(room)


def issue_token(room: Room, player_id: str):
    token = secrets.token_urlsafe(32)
    room.token_hashes[player_id] = hashlib.sha256(token.encode()).hexdigest()
    return token


def valid_token(room: Room, player_id: str, token):
    if not isinstance(token, str) or len(token) > 256:
        return False
    expected = room.token_hashes.get(player_id)
    return bool(expected and hmac.compare_digest(expected, hashlib.sha256(token.encode()).hexdigest()))


@app.on_event("startup")
async def restore_rooms():
    rooms.clear()
    for snapshot in store.load_rooms():
        room = Room(snapshot["code"], snapshot["host_id"])
        room.players = {pid: Player(**{**data, "connected": False})
                        for pid, data in snapshot["players"].items()}
        room.token_hashes = snapshot["token_hashes"]
        room.role_config = RoleConfig(**snapshot["role_config"])
        for field in ("phase", "day_number", "night_actions", "votes", "chat",
                      "events", "winner", "falci_results"):
            setattr(room, field, snapshot[field])
        room.created_at = datetime.fromisoformat(snapshot["created_at"])
        rooms[room.code] = room


# ---------- REST endpoints ----------
@api_router.get("/")
async def root():
    return {"ok": True, "service": "vampir-koylu"}


@api_router.post("/rooms")
async def create_room(body: CreateRoomBody):
    if not body.host_name.strip():
        raise HTTPException(status_code=400, detail="İsim boş olamaz")
    async with rooms_lock:
        code = gen_code()
        host_id = str(uuid.uuid4())
        room = Room(code=code, host_id=host_id)
        host = Player(id=host_id, name=body.host_name.strip()[:20], is_host=True, is_narrator=body.host_is_narrator)
        room.players[host_id] = host
        rooms[code] = room
        token = issue_token(room, host_id)
        save_room(room)
    return {"code": code, "player_id": host_id, "session_token": token}


@api_router.post("/rooms/{code}/join")
async def join_room(code: str, body: JoinRoomBody):
    code = code.upper()
    room = rooms.get(code)
    if not room:
        raise HTTPException(status_code=404, detail="Oda bulunamadı")
    if room.phase != PHASE_LOBBY:
        raise HTTPException(status_code=400, detail="Oyun zaten başladı")
    if len(room.players) >= 16:
        raise HTTPException(status_code=400, detail="Oda dolu (max 16)")
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="İsim boş olamaz")
    name = body.name.strip()[:20]
    if any(p.name.lower() == name.lower() for p in room.players.values()):
        raise HTTPException(status_code=400, detail="Bu isim zaten alınmış")
    player_id = str(uuid.uuid4())
    room.players[player_id] = Player(id=player_id, name=name)
    token = issue_token(room, player_id)
    await broadcast(room)
    return {"code": code, "player_id": player_id, "session_token": token}


@api_router.get("/rooms/{code}")
async def get_room(code: str):
    code = code.upper()
    room = rooms.get(code)
    if not room:
        raise HTTPException(status_code=404, detail="Oda bulunamadı")
    return room.public_state()


@api_router.get("/history")
async def history(limit: int = 20):
    return store.history(max(1, min(limit, 100)))


# ---------- WebSocket ----------
@app.websocket("/api/ws/{code}")
async def ws_endpoint(websocket: WebSocket, code: str, player_id: str):
    code = code.upper()
    await websocket.accept()
    room = rooms.get(code)
    if not room or player_id not in room.players:
        await websocket.send_json({"type": "error", "message": "Oda veya oyuncu bulunamadı"})
        await websocket.close(code=4404)
        return

    # Authenticate before exposing private state or replacing another connection.
    origin = websocket.headers.get("origin")
    if origin and origin not in allowed_origins:
        await websocket.close(code=4403)
        return
    try:
        auth = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        if not isinstance(auth, dict) or auth.get("type") != "authenticate" or not valid_token(room, player_id, auth.get("token")):
            await websocket.close(code=4401)
            return
    except WebSocketDisconnect:
        return
    except (asyncio.TimeoutError, ValueError):
        await websocket.close(code=4401)
        return

    # If there's an existing connection for this player, close it (takeover-style reconnect)
    existing = room.connections.get(player_id)
    if existing is not None and existing is not websocket:
        try:
            await existing.close(code=4409)
        except Exception:
            pass

    room.connections[player_id] = websocket
    room.players[player_id].connected = True
    # Personal welcome-back / initial state event
    await websocket.send_json({"type": "state", "payload": room.public_state(player_id)})
    await broadcast(room)

    try:
        while True:
            data = await websocket.receive_json()
            async with room.lock:
                if room.connections.get(player_id) is not websocket or player_id not in room.players:
                    break
                if not isinstance(data, dict) or not isinstance(data.get("payload", {}), dict):
                    continue
                t = data.get("type")
                payload = data.get("payload", {})
                player = room.players[player_id]
    
                if t == "chat":
                    text = (payload.get("text") or "").strip()[:200]
                    if text:
                        msg = {"from": player.name, "text": text, "at": datetime.now(timezone.utc).isoformat()}
                        room.chat.append(msg)
                        room.chat = room.chat[-100:]
                        save_room(room)
                        for pid, ws in list(room.connections.items()):
                            try:
                                await ws.send_json({"type": "chat", "payload": msg})
                            except Exception:
                                pass
    
                elif t == "update_config":
                    if player.id == room.host_id and room.phase == PHASE_LOBBY:
                        try:
                            room.role_config = RoleConfig(**payload)
                        except Exception:
                            pass
                        await broadcast(room)
    
                elif t == "set_narrator":
                    if player.id == room.host_id and room.phase == PHASE_LOBBY:
                        target_id = payload.get("player_id")
                        is_narrator = bool(payload.get("is_narrator", False))
                        # Clear all narrators first if setting a new one
                        if is_narrator:
                            for p in room.players.values():
                                p.is_narrator = False
                        if target_id in room.players:
                            room.players[target_id].is_narrator = is_narrator
                        await broadcast(room)
    
                elif t == "kick":
                    if player.id == room.host_id and room.phase == PHASE_LOBBY:
                        target_id = payload.get("player_id")
                        if target_id in room.players and target_id != room.host_id:
                            room.players.pop(target_id, None)
                            room.token_hashes.pop(target_id, None)
                            if target_id in room.connections:
                                try:
                                    await room.connections[target_id].close(code=4404)
                                except Exception:
                                    pass
                                room.connections.pop(target_id, None)
                        await broadcast(room)
    
                elif t == "start_game":
                    if player.id == room.host_id and room.phase == PHASE_LOBBY:
                        non_narrators = [p for p in room.players.values() if not p.is_narrator]
                        if len(non_narrators) < 6:
                            await websocket.send_json({"type": "error", "message": "En az 6 oyuncu gerekli (anlatıcı hariç)"})
                        else:
                            err = assign_roles(room)
                            if err:
                                await websocket.send_json({"type": "error", "message": err})
                            else:
                                room.phase = PHASE_NIGHT
                                room.day_number = 1
                                room.events.append(f"🌙 Oyun başladı. Gece {room.day_number} çöktü...")
                                await broadcast(room)
    
                elif t == "night_action":
                    if room.phase == PHASE_NIGHT and player.alive and not player.is_narrator:
                        action = payload.get("action")
                        target_id = payload.get("target_id")
                        valid = False
                        if player.role == ROLE_VAMPIR and action == "kill" and target_id in room.players:
                            tgt = room.players[target_id]
                            if tgt.alive and tgt.role != ROLE_VAMPIR and not tgt.is_narrator:
                                valid = True
                        elif player.role == ROLE_DOKTOR and action == "save" and target_id in room.players:
                            tgt = room.players[target_id]
                            if tgt.alive and not tgt.is_narrator:
                                valid = True
                        elif player.role == ROLE_FALCI and action == "investigate" and target_id in room.players:
                            tgt = room.players[target_id]
                            if tgt.alive and tgt.id != player.id and not tgt.is_narrator:
                                valid = True
                        elif player.role in (ROLE_KOYLU, ROLE_AVCI) and action == "sleep":
                            valid = True
                            target_id = None
    
                        if valid:
                            room.night_actions[player_id] = {"action": action, "target_id": target_id}
                            # Check if all alive non-narrator players have submitted
                            alive = [p for p in room.alive_players()]
                            if all(p.id in room.night_actions for p in alive):
                                await resolve_night(room)
                            await broadcast(room)
    
                elif t == "start_voting":
                    # Host or narrator can start voting from day
                    allowed = player.id == room.host_id or player.is_narrator
                    if allowed and room.phase == PHASE_DAY:
                        room.phase = PHASE_VOTING
                        room.votes = {}
                        await broadcast(room)
    
                elif t == "vote":
                    if room.phase == PHASE_VOTING and player.alive and not player.is_narrator:
                        target_id = payload.get("target_id")  # can be "skip"
                        if target_id == "skip" or (target_id in room.players and room.players[target_id].alive and not room.players[target_id].is_narrator):
                            room.votes[player_id] = target_id
                            alive = room.alive_players()
                            if all(p.id in room.votes for p in alive):
                                await resolve_voting(room)
                            await broadcast(room)
    
                elif t == "end_voting":
                    allowed = player.id == room.host_id or player.is_narrator
                    if allowed and room.phase == PHASE_VOTING:
                        await resolve_voting(room)
                        await broadcast(room)
    
                elif t == "leave":
                    break

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.error(f"ws error: {e}")
    finally:
        # Only remove if the current connection is still this one (avoid clobbering a fresh reconnect)
        if room.connections.get(player_id) is websocket:
            room.connections.pop(player_id, None)
            if player_id in room.players:
                room.players[player_id].connected = False
        # Preserve disconnected rooms for reconnects, including after a restart.
        await broadcast(room)



app.include_router(api_router)

allowed_origins = [origin.strip() for origin in os.environ.get(
    "ALLOWED_ORIGINS", "http://localhost:8081,http://127.0.0.1:8081"
).split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


