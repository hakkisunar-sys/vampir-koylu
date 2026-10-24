import { BACKEND } from "@/src/config";
import { useState, useCallback } from "react";
import { Text, View, StyleSheet, TouchableOpacity, ImageBackground, ScrollView } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { theme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

const CASTLE_BG = "https://images.pexels.com/photos/34860323/pexels-photo-34860323.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940";

type ActiveRoom = { code: string; pid: string; phase: string; playerName: string };

export default function Home() {
  const router = useRouter();
  const [active, setActive] = useState<ActiveRoom | null>(null);

  const checkActive = useCallback(async () => {
    const code = await storage.getItem("vk_active_room", "" as string);
    if (!code) { setActive(null); return; }
    const pid = await storage.getItem(`vk_pid_${code}`, "" as string);
    if (!pid) { setActive(null); return; }
    // Verify room still exists AND player still listed
    try {
      const res = await fetch(`${BACKEND}/api/rooms/${code}`);
      if (res.status === 404) throw new Error("gone");
      if (!res.ok) return;
      const st = await res.json();
      const me = (st.players || []).find((p: any) => p.id === pid);
      if (!me || st.phase === "ended") throw new Error("gone");
      setActive({ code, pid, phase: st.phase, playerName: me.name });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "gone") return;
      // Stale — clean up
      await storage.removeItem("vk_active_room");
      await storage.removeItem(`vk_pid_${code}`);
      setActive(null);
    }
  }, []);

  useFocusEffect(useCallback(() => { checkActive(); }, [checkActive]));

  return (
    <View style={styles.root} testID="home-screen">
      <ImageBackground source={{ uri: CASTLE_BG }} style={StyleSheet.absoluteFill} resizeMode="cover">
        <LinearGradient
          colors={["rgba(9,5,10,0.55)", "rgba(9,5,10,0.92)", "rgba(9,5,10,1)"]}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFill}
        />
      </ImageBackground>
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>KLASİK SOSYAL ÇIKARIM</Text>
            <Text style={styles.title} testID="app-title">VAMPİR{"\n"}KÖYLÜ</Text>
            <View style={styles.divider} />
            <Text style={styles.subtitle}>
              Gece çöker. Kanı dökülenin sırrı sabahla açığa çıkar. Köyü kurtarmak senin elinde.
            </Text>
          </View>

          {active && (
            <TouchableOpacity
              testID="resume-room-btn"
              style={styles.resumeCard}
              activeOpacity={0.85}
              onPress={() => router.push({ pathname: "/room/[code]", params: { code: active.code, pid: active.pid } })}
            >
              <View style={styles.resumeDot} />
              <View style={{ flex: 1 }}>
                <Text style={styles.resumeLabel}>DEVAM EDEN OYUN</Text>
                <Text style={styles.resumeCode} testID="resume-code">#{active.code}  •  {phaseTr(active.phase)}</Text>
                <Text style={styles.resumeName}>{active.playerName} olarak</Text>
              </View>
              <Text style={styles.resumeChevron}>›</Text>
            </TouchableOpacity>
          )}

          <View style={styles.actions}>
            <TouchableOpacity
              testID="create-room-btn"
              style={styles.primaryBtn}
              activeOpacity={0.85}
              onPress={() => router.push("/create")}
            >
              <Text style={styles.primaryBtnText}>ODA OLUŞTUR</Text>
              <Text style={styles.btnSub}>Yeni oyun başlat ve arkadaşlarını davet et</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="join-room-btn"
              style={styles.secondaryBtn}
              activeOpacity={0.85}
              onPress={() => router.push("/join")}
            >
              <Text style={styles.secondaryBtnText}>ODAYA KATIL</Text>
              <Text style={styles.btnSub}>5 haneli oda kodu ile katıl</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="history-btn"
              style={styles.ghostBtn}
              activeOpacity={0.7}
              onPress={() => router.push("/history")}
            >
              <Text style={styles.ghostBtnText}>📜  Oyun Geçmişi</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>6–15 oyuncu  •  Türkçe  •  Gerçek zamanlı</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function phaseTr(p: string) {
  switch (p) {
    case "lobby": return "Lobide";
    case "night": return "Gece devam ediyor";
    case "day": return "Gündüz devam ediyor";
    case "voting": return "Oylama devam ediyor";
    default: return p;
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  safe: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 28, paddingVertical: 24, justifyContent: "space-between" },
  header: { marginTop: 32, alignItems: "flex-start" },
  eyebrow: { color: theme.colors.primary, fontSize: 11, letterSpacing: 4, fontWeight: "700", marginBottom: 14 },
  title: {
    color: theme.colors.textPrimary, fontSize: 56, fontWeight: "900", letterSpacing: -2, lineHeight: 58,
    textShadowColor: "rgba(220,38,38,0.55)", textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 22,
  },
  divider: { height: 2, width: 64, backgroundColor: theme.colors.primary, marginTop: 18, marginBottom: 18 },
  subtitle: { color: theme.colors.textSecondary, fontSize: 15, lineHeight: 23, maxWidth: 320 },
  resumeCard: {
    marginTop: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "rgba(220,38,38,0.14)",
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: "rgba(220,38,38,0.45)",
    padding: 18,
  },
  resumeDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.primary },
  resumeLabel: { color: theme.colors.primary, fontSize: 10, letterSpacing: 2, fontWeight: "700" },
  resumeCode: { color: theme.colors.textPrimary, fontSize: 16, fontWeight: "800", marginTop: 4, letterSpacing: 1 },
  resumeName: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 2 },
  resumeChevron: { color: theme.colors.textPrimary, fontSize: 28, fontWeight: "300" },
  actions: { gap: 14, marginTop: 24 },
  primaryBtn: {
    backgroundColor: theme.colors.primary, paddingVertical: 20, paddingHorizontal: 22,
    borderRadius: theme.radius.lg, ...theme.shadow.glow,
  },
  primaryBtnText: { color: "#fff", fontSize: 18, fontWeight: "800", letterSpacing: 2 },
  secondaryBtn: {
    backgroundColor: theme.colors.surface, paddingVertical: 20, paddingHorizontal: 22,
    borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.borderAccent,
  },
  secondaryBtnText: { color: theme.colors.textPrimary, fontSize: 18, fontWeight: "800", letterSpacing: 2 },
  btnSub: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 4 },
  ghostBtn: { paddingVertical: 14, alignItems: "center" },
  ghostBtnText: { color: theme.colors.textSecondary, fontSize: 14, fontWeight: "600" },
  footer: { alignItems: "center", paddingTop: 24 },
  footerText: { color: theme.colors.textMuted, fontSize: 11, letterSpacing: 1 },
});
