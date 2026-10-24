import { useState } from "react";
import { Text, View, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { theme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

import { BACKEND } from "@/src/config";

export default function JoinRoom() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoin() {
    if (!name.trim()) { setError("Kullanıcı adı gerekli"); return; }
    if (code.trim().length !== 5) { setError("Oda kodu 5 karakter olmalı"); return; }
    setError(null);
    setLoading(true);
    try {
      const upCode = code.trim().toUpperCase();
      const res = await fetch(`${BACKEND}/api/rooms/${upCode}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Katılma başarısız");
      }
      const data = await res.json();
      if (!await storage.secureSet(`vk_token_${data.code}`, data.session_token)) {
        throw new Error("Oturum bu cihaza kaydedilemedi. Tarayıcı depolama izinlerini kontrol edin.");
      }
      await storage.setItem("vk_name", name.trim());
      await storage.setItem(`vk_pid_${data.code}`, data.player_id);
      router.replace({ pathname: "/room/[code]", params: { code: data.code, pid: data.player_id } });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <TouchableOpacity testID="back-btn" onPress={() => router.back()} style={styles.backBtn}>
            <Text style={styles.backText}>‹  Geri</Text>
          </TouchableOpacity>

          <Text style={styles.eyebrow}>OYUNA KATIL</Text>
          <Text style={styles.title}>Odaya Katıl</Text>
          <Text style={styles.subtitle}>Sana paylaşılan 5 haneli oda kodunu gir.</Text>

          <View style={styles.field}>
            <Text style={styles.label}>KULLANICI ADIN</Text>
            <TextInput
              testID="join-name-input"
              value={name}
              onChangeText={setName}
              placeholder="örn. Mert"
              placeholderTextColor={theme.colors.textMuted}
              style={styles.input}
              maxLength={20}
              autoCapitalize="words"
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>ODA KODU</Text>
            <TextInput
              testID="room-code-input"
              value={code}
              onChangeText={(v) => setCode(v.toUpperCase().replace(/\s/g, ""))}
              placeholder="ABC12"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.input, styles.codeInput]}
              maxLength={5}
              autoCapitalize="characters"
              autoCorrect={false}
            />
          </View>

          {error && <Text style={styles.error} testID="join-error">{error}</Text>}

          <TouchableOpacity
            testID="submit-join-btn"
            style={[styles.primaryBtn, loading && { opacity: 0.6 }]}
            disabled={loading}
            onPress={handleJoin}
            activeOpacity={0.85}
          >
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>KATIL</Text>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  scroll: { padding: 24, paddingTop: 8 },
  backBtn: { paddingVertical: 12, alignSelf: "flex-start" },
  backText: { color: theme.colors.textSecondary, fontSize: 16 },
  eyebrow: { color: theme.colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "700", marginTop: 8 },
  title: { color: theme.colors.textPrimary, fontSize: 36, fontWeight: "900", letterSpacing: -1, marginTop: 8 },
  subtitle: { color: theme.colors.textSecondary, fontSize: 14, lineHeight: 21, marginTop: 12, marginBottom: 32 },
  field: { marginBottom: 20 },
  label: { color: theme.colors.textMuted, fontSize: 11, letterSpacing: 2, fontWeight: "700", marginBottom: 10 },
  input: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    paddingHorizontal: 18,
    paddingVertical: 16,
    color: theme.colors.textPrimary,
    fontSize: 16,
  },
  codeInput: {
    fontSize: 32,
    letterSpacing: 12,
    textAlign: "center",
    fontWeight: "900",
    paddingVertical: 20,
  },
  error: { color: theme.colors.danger, marginBottom: 12, fontSize: 14 },
  primaryBtn: {
    backgroundColor: theme.colors.primary,
    paddingVertical: 18,
    borderRadius: theme.radius.lg,
    alignItems: "center",
    marginTop: 8,
    ...theme.shadow.glow,
  },
  primaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "800", letterSpacing: 2 },
});
