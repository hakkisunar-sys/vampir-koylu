# Vampir Köylü — PRD

## Overview
Turkish real-time online multiplayer social deduction game (classic Werewolf/Mafia). Guest mode with room codes, customizable roles, gothic dark theme, WebSocket-based sync, and MongoDB-persisted game history.

## Tech Stack
- **Backend**: FastAPI + Motor (MongoDB) + WebSockets, in-memory room state, persisted completed games
- **Frontend**: Expo Router (React Native + React Native Web), TypeScript, custom gothic theme

## Roles
- **Vampir** 🧛 — each night selects a victim (majority vote among vampires)
- **Doktor** ⚕️ — each night protects one player (incl. self) from vampire attack
- **Falcı** 🔮 — each night investigates one player and learns their true role
- **Avcı** 🏹 — if hanged during voting, takes one random alive player with them
- **Köylü** 👨‍🌾 — no night ability; deduces and votes during day

## Screens
- `/` Home — title + Oda Oluştur / Odaya Katıl / Oyun Geçmişi
- `/create` — host name + narrator toggle, creates room
- `/join` — nickname + 5-char code
- `/room/[code]` — lobby (config + start) → night → day → voting → ended
- `/history` — past games with stats + expandable card

## Backend API
- `POST /api/rooms` — create room, returns `{code, player_id}`
- `POST /api/rooms/{code}/join` — join, returns `{code, player_id}`
- `GET /api/rooms/{code}` — public state (no roles)
- `GET /api/history` — completed games
- `WS /api/ws/{code}?player_id=...` — real-time state stream. Client messages: `chat`, `update_config`, `set_narrator`, `kick`, `start_game`, `night_action`, `start_voting`, `vote`, `end_voting`, `leave`

## Win Conditions
- **Vampirler kazanır** — vampires ≥ non-vampires alive
- **Köylüler kazanır** — 0 vampires alive

## Game Flow
1. Lobby: host configures role counts (min 6 non-narrator players)
2. Night: roles submit actions; auto-resolves when all alive players submit
3. Day: discussion; host/narrator opens voting
4. Voting: alive players vote a target or skip; auto-resolves on unanimous or manual end
5. Repeat until win condition met → persist game, show end screen

## Design
Gothic dark theme (Archetype 5): void-black background (#09050A), blood red primary (#DC2626), candlelight amber secondary (#F59E0B), Cinzel-serif inspired heavy dramatic titles.

## Storage
- Ephemeral: in-memory `rooms` dict (rooms wiped on backend restart — acceptable per spec)
- Persistent: MongoDB `games` collection for completed game history
- Client: `@react-native-async-storage/async-storage` via `@/src/utils/storage` for player_id/name caching per room

## Known Limits
- Single backend instance (rooms not shared across replicas)
- Rooms cleaned up when no player connected + phase is lobby/ended
- No reconnection recovery for mid-game phases (state persists in room until final disconnect)
