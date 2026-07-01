import { useEffect, useRef, useState, useCallback } from "react";

export type GameState = {
  code: string;
  phase: "lobby" | "night" | "day" | "voting" | "ended";
  day_number: number;
  host_id: string;
  players: {
    id: string;
    name: string;
    is_host: boolean;
    is_narrator: boolean;
    alive: boolean;
    connected: boolean;
    role: string | null;
  }[];
  role_config: { vampir: number; doktor: number; falci: number; avci: number };
  events: string[];
  winner: string | null;
  vote_tally: Record<string, number>;
  my_role: string | null;
  my_action_done: boolean;
  my_falci_results: { target_id: string; target_name: string; role: string }[];
  my_vote: string | null;
};

export type ChatMsg = { from: string; text: string; at: string };

function buildWsUrl(code: string, playerId: string) {
  const base = process.env.EXPO_PUBLIC_BACKEND_URL || "";
  const wsBase = base.replace(/^http/, "ws");
  return `${wsBase}/api/ws/${code}?player_id=${encodeURIComponent(playerId)}`;
}

export function useGameSocket(code: string | null, playerId: string | null) {
  const [state, setState] = useState<GameState | null>(null);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef(0);
  const closedByUser = useRef(false);

  const connect = useCallback(() => {
    if (!code || !playerId) return;
    closedByUser.current = false;
    try {
      const ws = new WebSocket(buildWsUrl(code, playerId));
      wsRef.current = ws;
      ws.onopen = () => {
        setConnected(true);
        attemptRef.current = 0;
      };
      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          if (data.type === "state") setState(data.payload);
          else if (data.type === "chat") setChat((prev) => [...prev, data.payload]);
          else if (data.type === "error") setError(data.message);
        } catch {}
      };
      ws.onerror = () => {};
      ws.onclose = () => {
        setConnected(false);
        if (closedByUser.current) return;
        attemptRef.current += 1;
        const delay = Math.min(1000 * 2 ** attemptRef.current, 8000);
        reconnectRef.current = setTimeout(connect, delay);
      };
    } catch (e) {
      console.warn("ws connect err", e);
    }
  }, [code, playerId]);

  useEffect(() => {
    connect();
    return () => {
      closedByUser.current = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.close();
      }
    };
  }, [connect]);

  const send = useCallback((type: string, payload: any = {}) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { state, chat, error, connected, send, clearError };
}
