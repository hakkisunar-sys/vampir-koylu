import { useEffect, useState } from "react";
import { Text, View, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { theme, ROLE_INFO } from "@/src/theme";

import { BACKEND } from "@/src/config";

type Game = {
  id: string;
  code: string;
  winner: string;
  day_number: number;
  players: { name: string; role: string; alive: boolean; is_narrator: boolean }[];
  events: string[];
  ended_at: string;
};

export default function History() {
  const router = useRouter();
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${BACKEND}/api/history`);
        if (!res.ok) throw new Error("Geçmiş yüklenemedi");
        const data = await res.json();
        setGames(data || []);
      } catch { setError("Oyun geçmişine ulaşılamadı. Bağlantını kontrol edip tekrar aç."); }
      setLoading(false);
    })();
  }, []);

  const stats = games.reduce(
    (acc, g) => {
      acc.total += 1;
      if (g.winner === "vampirler") acc.vampirWins += 1;
      else if (g.winner === "koyluler") acc.koyluWins += 1;
      return acc;
    },
    { total: 0, vampirWins: 0, koyluWins: 0 }
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>‹  Geri</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Oyun Geçmişi</Text>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statBox}>
          <Text style={styles.statValue} testID="stat-total">{stats.total}</Text>
          <Text style={styles.statLabel}>Toplam Oyun</Text>
        </View>
        <View style={[styles.statBox, { borderColor: "rgba(220,38,38,0.4)" }]}>
          <Text style={[styles.statValue, { color: theme.colors.primary }]} testID="stat-vampir">{stats.vampirWins}</Text>
          <Text style={styles.statLabel}>Vampir Galibiyeti</Text>
        </View>
        <View style={[styles.statBox, { borderColor: "rgba(245,158,11,0.4)" }]}>
          <Text style={[styles.statValue, { color: theme.colors.secondary }]} testID="stat-koylu">{stats.koyluWins}</Text>
          <Text style={styles.statLabel}>Köylü Galibiyeti</Text>
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        {error && <Text style={{ color: theme.colors.danger }}>{error}</Text>}
        {loading && <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 32 }} />}
        {!loading && !error && games.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyEmoji}>🕯️</Text>
            <Text style={styles.emptyTitle}>Henüz oyun yok</Text>
            <Text style={styles.emptyText}>İlk vampir avına çık ve geçmişe yazıl.</Text>
          </View>
        )}
        {games.map((g) => (
          <TouchableOpacity
            key={g.id}
            testID={`game-card-${g.code}`}
            style={[styles.card, g.winner === "vampirler" ? styles.cardVampir : styles.cardKoylu]}
            onPress={() => setExpanded(expanded === g.id ? null : g.id)}
            activeOpacity={0.85}
          >
            <View style={styles.cardHead}>
              <Text style={styles.cardCode}>#{g.code}</Text>
              <Text style={[styles.cardWinner, { color: g.winner === "vampirler" ? theme.colors.primary : theme.colors.secondary }]}>
                {g.winner === "vampirler" ? "🧛 VAMPİRLER" : "🌾 KÖYLÜLER"}
              </Text>
            </View>
            <Text style={styles.cardMeta}>
              {g.players.length} oyuncu  •  {g.day_number} gün  •  {new Date(g.ended_at).toLocaleDateString("tr-TR")}
            </Text>
            {expanded === g.id && (
              <View style={styles.expanded}>
                <Text style={styles.expandedLabel}>OYUNCULAR</Text>
                {g.players.map((p, i) => (
                  <View key={i} style={styles.playerRow}>
                    <Text style={styles.playerName}>{p.is_narrator ? "🎭 " : ""}{p.name}</Text>
                    <Text style={[styles.playerRole, { color: p.role ? ROLE_INFO[p.role]?.color || "#fff" : "#fff" }]}>
                      {p.role ? `${ROLE_INFO[p.role]?.emoji || ""} ${ROLE_INFO[p.role]?.label || p.role}` : "—"}
                      {!p.alive ? "  💀" : ""}
                    </Text>
                  </View>
                ))}
                <Text style={[styles.expandedLabel, { marginTop: 14 }]}>OLAY KAYDI</Text>
                {g.events.slice(-8).map((ev, i) => (
                  <Text key={i} style={styles.event}>{ev}</Text>
                ))}
              </View>
            )}
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  header: { paddingHorizontal: 24, paddingTop: 8 },
  backBtn: { paddingVertical: 12, alignSelf: "flex-start" },
  backText: { color: theme.colors.textSecondary, fontSize: 16 },
  title: { color: theme.colors.textPrimary, fontSize: 32, fontWeight: "900", marginTop: 6, letterSpacing: -1 },
  statsRow: { flexDirection: "row", gap: 10, paddingHorizontal: 20, marginTop: 18, marginBottom: 8 },
  statBox: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    padding: 14,
    alignItems: "center",
  },
  statValue: { color: theme.colors.textPrimary, fontSize: 24, fontWeight: "900" },
  statLabel: { color: theme.colors.textMuted, fontSize: 10, letterSpacing: 1, marginTop: 4, textAlign: "center" },
  empty: { alignItems: "center", marginTop: 48, paddingHorizontal: 24 },
  emptyEmoji: { fontSize: 56 },
  emptyTitle: { color: theme.colors.textPrimary, fontSize: 20, fontWeight: "800", marginTop: 16 },
  emptyText: { color: theme.colors.textSecondary, fontSize: 14, marginTop: 8, textAlign: "center" },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 18,
    marginBottom: 12,
    borderWidth: 1,
  },
  cardVampir: { borderColor: "rgba(220,38,38,0.35)" },
  cardKoylu: { borderColor: "rgba(245,158,11,0.35)" },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardCode: { color: theme.colors.textPrimary, fontSize: 16, fontWeight: "800", letterSpacing: 2 },
  cardWinner: { fontSize: 13, fontWeight: "800", letterSpacing: 1 },
  cardMeta: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 6 },
  expanded: { marginTop: 14, borderTopWidth: 1, borderTopColor: theme.colors.borderSubtle, paddingTop: 14 },
  expandedLabel: { color: theme.colors.textMuted, fontSize: 10, letterSpacing: 2, fontWeight: "700", marginBottom: 8 },
  playerRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 },
  playerName: { color: theme.colors.textPrimary, fontSize: 14 },
  playerRole: { fontSize: 13, fontWeight: "700" },
  event: { color: theme.colors.textSecondary, fontSize: 12, marginVertical: 2, lineHeight: 18 },
});
