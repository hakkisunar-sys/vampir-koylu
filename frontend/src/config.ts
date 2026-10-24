import { Platform } from "react-native";

// Native devices must receive an explicit server origin at build/start time.
// Web builds can use a same-origin reverse proxy for /api and WebSocket traffic.
export const BACKEND = (process.env.EXPO_PUBLIC_BACKEND_URL ||
  (Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8000")
).replace(/\/+$/, "");
