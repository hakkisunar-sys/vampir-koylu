import { useState } from "react";
import { Text, View, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, ScrollView, Switch, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { theme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

import { BACKEND } from "@/src/config";

export default function CreateRoom() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [isNarrator, setIsNarrator] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    if (!name.trim()) {
      setError("Lütfen bir kullanıcı adı gir");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${BACKEND}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host_name: name.trim(), host_is_narrator: isNarrator }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Oda oluşturulamadı");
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

          <Text style={styles.eyebrow}>YENİ OYUN</Text>
          <Text style={styles.title}>Oda Oluştur</Text>
          <Text style={styles.subtitle}>
            Sen ev sahibisin. Oda kodunu paylaş ve oyuncular katılsın. Roller başlamadan önce yapılandırılır.
          </Text>

          <View style={styles.field}>
            <Text style={styles.label}>KULLANICI ADIN</Text>
            <TextInput
              testID="host-name-input"
              value={name}
              onChangeText={setName}
              placeholder="örn. Aslı"
              placeholderTextColor={theme.colors.textMuted}
              style={styles.input}
              maxLength={20}
              autoCapitalize="words"
              returnKeyType="done"
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchLabel}>Anlatıcı Modu</Text>
              <Text style={styles.switchHint}>
                Açık: sen oynamazsın, oyunu yönetirsin. Kapalı: sen de oynarsın.
              </Text>
            </View>
            <Switch
              testID="narrator-toggle"
              value={isNarrator}
              onValueChange={setIsNarrator}
              trackColor={{ false: "#2a1a1a", true: theme.colors.primary }}
              thumbColor="#fff"
            />
          </View>

          {error && <Text style={styles.error} testID="create-error">{error}</Text>}

          <TouchableOpacity
            testID="submit-create-btn"
            style={[styles.primaryBtn, loading && { opacity: 0.6 }]}
            disabled={loading}
            onPress={handleCreate}
            activeOpacity={0.85}
          >
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>ODAYI KUR</Text>}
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
  field: { marginBottom: 24 },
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
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: 18,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    marginBottom: 24,
    gap: 16,
  },
  switchLabel: { color: theme.colors.textPrimary, fontSize: 16, fontWeight: "700" },
  switchHint: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 4 },
  error: { color: theme.colors.danger, marginBottom: 12, fontSize: 14 },
  primaryBtn: {
    backgroundColor: theme.colors.primary,
    paddingVertical: 18,
    borderRadius: theme.radius.lg,
    alignItems: "center",
    ...theme.shadow.glow,
  },
  primaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "800", letterSpacing: 2 },
});
