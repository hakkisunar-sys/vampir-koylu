import { BACKEND } from "./config";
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

export function useGameSocket(code: string | null, playerId: string | null, token: string | null) {
  const [state, setState] = useState<GameState | null>(null);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let current: WebSocket | null = null;
    setState(null);
    setChat([]);
    setError(null);
    setConnected(false);
    if (!code || !playerId || !token) return;

    const connect = () => {
      if (disposed) return;
      const socket = new WebSocket(`${BACKEND.replace(/^http/, "ws")}/api/ws/${encodeURIComponent(code)}?player_id=${encodeURIComponent(playerId)}`);
      current = socket;
      wsRef.current = socket;
      socket.onopen = () => {
        if (disposed) { socket.close(); return; }
        // Secret stays out of URLs, navigation parameters and access logs.
        socket.send(JSON.stringify({ type: "authenticate", token }));
      };
      socket.onmessage = (event) => {
        if (disposed || current !== socket) return;
        try {
          const data = JSON.parse(event.data);
          if (data.type === "state") {
            setState(data.payload);
            setConnected(true);
            setError(null);
            attempt = 0;
          } else if (data.type === "chat") setChat(prev => [...prev.slice(-99), data.payload]);
          else if (data.type === "error") setError(data.message);
        } catch { /* Ignore malformed server messages. */ }
      };
      socket.onerror = () => {};
      socket.onclose = (event) => {
        if (disposed || current !== socket) return;
        setConnected(false);
        if ([4401, 4403, 4404, 4409].includes(event.code)) {
          setError(event.code === 4409 ? "Oturum başka bir bağlantıda açıldı." : "Oturum doğrulanamadı veya oda artık mevcut değil. Ana ekrana dön.");
          return;
        }
        setError("Bağlantı kesildi; yeniden bağlanılıyor...");
        timer = setTimeout(connect, Math.min(1000 * 2 ** attempt++, 8000));
      };
    };
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      if (current) {
        current.onclose = null;
        current.close();
      }
      wsRef.current = null;
    };
  }, [code, playerId, token]);

  const send = useCallback((type: string, payload: any = {}) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, payload }));
    }
  }, []);
  const clearError = useCallback(() => setError(null), []);
  return { state, chat, error, connected, send, clearError };
}
