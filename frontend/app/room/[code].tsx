import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, TextInput, Modal, KeyboardAvoidingView, Platform, Share } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { theme, ROLE_INFO } from "@/src/theme";
import { useGameSocket } from "@/src/useGameSocket";
import { storage } from "@/src/utils/storage";
import PressHoldReveal from "@/src/components/PressHoldReveal";

export default function RoomScreen() {
  const { code: rawCode, pid: rawPid } = useLocalSearchParams<{ code: string; pid?: string }>();
  const router = useRouter();
  const code = String(rawCode || "").toUpperCase();
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [resolving, setResolving] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setResolving(true);
    setPlayerId(null);
    setToken(null);
    (async () => {
      const saved = await storage.getItem(`vk_pid_${code}`, "");
      const secret = await storage.secureGet(`vk_token_${code}`, "");
      if (!cancelled) {
        setPlayerId(saved || (rawPid ? String(rawPid) : null));
        setToken(secret || null);
        setResolving(false);
      }
    })();
    return () => { cancelled = true; };
  }, [code, rawPid]);

  const { state, chat, error, connected, send, clearError } = useGameSocket(code, playerId, token);

  // Persist active room for "Devam Et" on home; clear when game ends
  useEffect(() => {
    if (code && playerId && token) {
      storage.setItem("vk_active_room", code);
      storage.setItem(`vk_pid_${code}`, playerId);
    }
  }, [code, playerId, token]);

  useEffect(() => {
    if (state?.phase === "ended") storage.removeItem("vk_active_room");
  }, [state?.phase]);

  async function handleLeave() {
    await storage.removeItem("vk_active_room");
    router.replace("/");
  }

  if (resolving) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <ActivityIndicator style={{ marginTop: 60 }} color={theme.colors.primary} />
      </SafeAreaView>
    );
  }

  if (!playerId || !token) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <Text style={styles.errorBig} testID="missing-pid">Bu cihazda geçerli oyun oturumu bulunamadı. Lütfen ana ekrandan tekrar katılın.</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => router.replace("/")}> 
          <Text style={styles.primaryBtnText}>ANA EKRAN</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (!state) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={{ paddingTop: 60, alignItems: "center" }}>
          {!error && <ActivityIndicator color={theme.colors.primary} />}
          <Text style={{ color: theme.colors.textSecondary, marginTop: 16 }}>
            {error || (connected ? "Oda yükleniyor..." : "Sunucuya bağlanılıyor...")}
          </Text>
          <TouchableOpacity onPress={handleLeave} style={styles.primaryBtn}><Text style={styles.primaryBtnText}>ANA EKRAN</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, getPhaseBg(state.phase)]} edges={["top", "bottom"]} testID="room-screen">
      <RoomHeader code={code} state={state} connected={connected} onLeave={handleLeave} />
      <PhaseContent state={state} playerId={playerId} send={send} chat={chat} />
      <ErrorToast error={error} onClose={clearError} />
    </SafeAreaView>
  );
}

function getPhaseBg(phase: string) {
  if (phase === "night") return { backgroundColor: "#0a0306" };
  if (phase === "day" || phase === "voting") return { backgroundColor: "#0f0a05" };
  return { backgroundColor: theme.colors.bg };
}

function RoomHeader({ code, state, connected, onLeave }: any) {
  async function shareCode() {
    try { await Share.share({ message: `Vampir Köylü oyunumuza katıl! Oda kodu: ${code}` }); } catch {}
  }
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onLeave} testID="leave-btn" style={styles.leaveBtn}>
        <Text style={styles.leaveText}>✕</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={shareCode} testID="share-code-btn" style={styles.codeBox}>
        <Text style={styles.codeLabel}>ODA KODU</Text>
        <Text style={styles.codeValue} testID="room-code-display">{code}</Text>
      </TouchableOpacity>
      <View style={styles.statusBox}>
        <View style={[styles.dot, { backgroundColor: connected ? theme.colors.success : theme.colors.danger }]} />
        <Text style={styles.phaseLabel}>{phaseLabel(state.phase, state.day_number)}</Text>
      </View>
    </View>
  );
}

function phaseLabel(phase: string, day: number) {
  switch (phase) {
    case "lobby": return "LOBİ";
    case "night": return `GECE ${day}`;
    case "day": return `GÜNDÜZ ${day}`;
    case "voting": return `OYLAMA ${day}`;
    case "ended": return "OYUN BİTTİ";
    default: return phase.toUpperCase();
  }
}

function PhaseContent({ state, playerId, send, chat }: any) {
  if (state.phase === "lobby") return <LobbyView state={state} playerId={playerId} send={send} />;
  if (state.phase === "ended") return <EndView state={state} />;
  return <GameView state={state} playerId={playerId} send={send} chat={chat} />;
}

function LobbyView({ state, playerId, send }: any) {
  const me = state.players.find((p: any) => p.id === playerId);
  const isHost = me?.is_host;
  const cfg = state.role_config;
  const nonNarrators = state.players.filter((p: any) => !p.is_narrator).length;

  function updateCfg(key: string, delta: number) {
    const next = { ...cfg, [key]: Math.max(0, cfg[key] + delta) };
    send("update_config", next);
  }

  function setNarrator(pid: string, on: boolean) {
    send("set_narrator", { player_id: pid, is_narrator: on });
  }

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Text style={styles.sectionLabel}>OYUNCULAR ({state.players.length}/16)</Text>
      <View style={styles.card}>
        {state.players.map((p: any) => (
          <View key={p.id} style={styles.playerRow} testID={`lobby-player-${p.name}`}>
            <View style={{ flex: 1 }}>
              <Text style={styles.playerName}>
                {p.is_host ? "👑 " : ""}{p.is_narrator ? "🎭 " : ""}{p.name}
                {p.id === playerId ? "  (sen)" : ""}
              </Text>
              <Text style={styles.playerSub}>{p.connected ? "🟢 bağlı" : "⚫ bağlı değil"}</Text>
            </View>
            {isHost && p.id !== state.host_id && (
              <TouchableOpacity
                onPress={() => setNarrator(p.id, !p.is_narrator)}
                style={styles.smallBtn}
                testID={`toggle-narrator-${p.name}`}
              >
                <Text style={styles.smallBtnText}>{p.is_narrator ? "Oyuncu Yap" : "Anlatıcı Yap"}</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}
      </View>

      <Text style={styles.sectionLabel}>ROL DAĞILIMI</Text>
      <View style={styles.card}>
        <Text style={styles.cfgHint}>
          {nonNarrators} oynayan oyuncu için rolleri yapılandır. Kalan herkes 👨‍🌾 Köylü olur.
        </Text>
        {(["vampir", "doktor", "falci", "avci"] as const).map((k) => (
          <View key={k} style={styles.cfgRow} testID={`cfg-${k}`}>
            <Text style={styles.cfgLabel}>
              {ROLE_INFO[k].emoji}  {ROLE_INFO[k].label}
            </Text>
            <View style={styles.cfgControls}>
              <TouchableOpacity
                disabled={!isHost}
                onPress={() => updateCfg(k, -1)}
                style={[styles.stepBtn, !isHost && { opacity: 0.4 }]}
                testID={`cfg-${k}-minus`}
              >
                <Text style={styles.stepText}>−</Text>
              </TouchableOpacity>
              <Text style={styles.cfgValue} testID={`cfg-${k}-value`}>{cfg[k]}</Text>
              <TouchableOpacity
                disabled={!isHost}
                onPress={() => updateCfg(k, 1)}
                style={[styles.stepBtn, !isHost && { opacity: 0.4 }]}
                testID={`cfg-${k}-plus`}
              >
                <Text style={styles.stepText}>+</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
        <View style={[styles.cfgRow, { borderBottomWidth: 0, opacity: 0.7 }]}>
          <Text style={styles.cfgLabel}>👨‍🌾  Köylü</Text>
          <Text style={styles.cfgValue}>
            {Math.max(0, nonNarrators - (cfg.vampir + cfg.doktor + cfg.falci + cfg.avci))}
          </Text>
        </View>
      </View>

      {isHost && (
        <TouchableOpacity
          style={[styles.primaryBtn, nonNarrators < 6 && { opacity: 0.5 }]}
          onPress={() => send("start_game")}
          disabled={nonNarrators < 6}
          testID="start-game-btn"
        >
          <Text style={styles.primaryBtnText}>OYUNU BAŞLAT</Text>
          {nonNarrators < 6 && <Text style={styles.btnSub}>En az 6 oynayan oyuncu gerekli</Text>}
        </TouchableOpacity>
      )}
      {!isHost && (
        <View style={styles.waitingBox}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={styles.waitingText}>Ev sahibi oyunu başlatmasını bekliyoruz...</Text>
        </View>
      )}
    </ScrollView>
  );
}

function GameView({ state, playerId, send, chat }: any) {
  const me = state.players.find((p: any) => p.id === playerId);
  const isNarrator = me?.is_narrator;
  const [showRole, setShowRole] = useState(false);

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      {/* Role reveal (press-and-hold) */}
      {!isNarrator && state.my_role && (
        <View testID="role-badge">
          <PressHoldReveal
            lockedTitle="ROLÜNÜ GÖRMEK İÇİN BASILI TUT"
            lockedHint="Kartı basılı tut, ~1 sn sonra açılır. Bıraktığında kapanır."
            accent={ROLE_INFO[state.my_role]?.color}
            testID="press-hold-role"
          >
            <TouchableOpacity activeOpacity={1} onPress={() => setShowRole(true)} style={styles.revealInner}>
              <Text style={styles.roleEmoji}>{ROLE_INFO[state.my_role]?.emoji}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.roleBadgeLabel}>SENİN ROLÜN</Text>
                <Text style={[styles.roleBadgeName, { color: ROLE_INFO[state.my_role]?.color }]} testID="revealed-role-name">
                  {ROLE_INFO[state.my_role]?.label}
                </Text>
                <Text style={styles.revealDetail}>Bırakınca kapanır  •  Detay için tıkla</Text>
              </View>
            </TouchableOpacity>
          </PressHoldReveal>
        </View>
      )}
      {isNarrator && (
        <View style={[styles.roleBadge, { borderColor: "rgba(245,158,11,0.4)" }]}>
          <Text style={styles.roleEmoji}>🎭</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.roleBadgeLabel}>ROLÜN</Text>
            <Text style={[styles.roleBadgeName, { color: theme.colors.secondary }]}>Anlatıcı</Text>
          </View>
        </View>
      )}

      {/* Phase action card */}
      {state.phase === "night" && <NightActions state={state} playerId={playerId} send={send} />}
      {state.phase === "day" && <DayActions state={state} playerId={playerId} send={send} />}
      {state.phase === "voting" && <VotingActions state={state} playerId={playerId} send={send} />}

      {/* Falci results — also gated by press-and-hold */}
      {state.my_falci_results?.length > 0 && (
        <View style={{ marginTop: 18 }} testID="falci-results">
          <Text style={styles.sectionLabel}>🔮 FALCI BULGULARIN</Text>
          <PressHoldReveal
            lockedTitle="BULGULARINI GÖRMEK İÇİN BASILI TUT"
            lockedHint="Falcı sırların yalnızca sen bakarken açığa çıksın."
            accent={ROLE_INFO.falci.color}
            testID="press-hold-falci"
          >
            {state.my_falci_results.map((r: any, i: number) => (
              <View key={i} style={styles.playerRow}>
                <Text style={styles.playerName}>{r.target_name}</Text>
                <Text style={[styles.playerSub, { color: ROLE_INFO[r.role]?.color || "#fff", fontWeight: "700" }]}>
                  {ROLE_INFO[r.role]?.emoji} {ROLE_INFO[r.role]?.label}
                </Text>
              </View>
            ))}
          </PressHoldReveal>
        </View>
      )}

      {/* Players list */}
      <Text style={styles.sectionLabel}>OYUNCULAR</Text>
      <View style={styles.card}>
        {state.players.filter((p: any) => !p.is_narrator).map((p: any) => (
          <View key={p.id} style={[styles.playerRow, !p.alive && { opacity: 0.4 }]} testID={`game-player-${p.name}`}>
            <View style={{ flex: 1 }}>
              <Text style={styles.playerName}>
                {!p.alive ? "💀 " : ""}{p.name}{p.id === playerId ? "  (sen)" : ""}
              </Text>
              {p.role && (
                <Text style={[styles.playerSub, { color: ROLE_INFO[p.role]?.color }]}>
                  {ROLE_INFO[p.role]?.emoji} {ROLE_INFO[p.role]?.label}
                </Text>
              )}
            </View>
            {!p.connected && <Text style={styles.playerSub}>⚫</Text>}
          </View>
        ))}
      </View>

      {/* Event log */}
      <Text style={styles.sectionLabel}>OLAY KAYDI</Text>
      <View style={styles.card}>
        {state.events.length === 0 && <Text style={styles.eventLine}>Henüz olay yok...</Text>}
        {state.events.slice().reverse().map((ev: string, i: number) => (
          <Text key={i} style={styles.eventLine}>{ev}</Text>
        ))}
      </View>

      {/* Chat */}
      <ChatBox chat={chat} send={send} />

      {/* Role detail modal */}
      <Modal visible={showRole} transparent animationType="fade" onRequestClose={() => setShowRole(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalEmoji}>{state.my_role ? ROLE_INFO[state.my_role]?.emoji : ""}</Text>
            <Text style={[styles.modalRole, { color: ROLE_INFO[state.my_role || ""]?.color }]}>
              {ROLE_INFO[state.my_role || ""]?.label}
            </Text>
            <Text style={styles.modalDesc}>{ROLE_INFO[state.my_role || ""]?.desc}</Text>
            <Text style={styles.modalTeam}>
              Takım: {ROLE_INFO[state.my_role || ""]?.team === "vampir" ? "🧛 Vampirler" : "🌾 Köylüler"}
            </Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => setShowRole(false)} testID="close-role-modal">
              <Text style={styles.primaryBtnText}>ANLAŞILDI</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function NightActions({ state, playerId, send }: any) {
  const me = state.players.find((p: any) => p.id === playerId);
  if (!me || me.is_narrator) {
    return (
      <View style={[styles.card, styles.actionCard]}>
        <Text style={styles.actionTitle}>🌙 Gece çöktü...</Text>
        <Text style={styles.actionHint}>Roller gizli görevlerini yapıyor. Bekle.</Text>
      </View>
    );
  }
  if (!me.alive) {
    return (
      <View style={[styles.card, styles.actionCard]}>
        <Text style={styles.actionTitle}>💀 Sen öldün</Text>
        <Text style={styles.actionHint}>Sadece izleyebilirsin.</Text>
      </View>
    );
  }
  const role = me.role;
  const targets = state.players.filter((p: any) => p.alive && !p.is_narrator && (role === ROLE_INFO_KEY_DOKTOR ? true : p.id !== me.id));

  if (state.my_action_done) {
    return (
      <View style={[styles.card, styles.actionCard]}>
        <Text style={styles.actionTitle}>✓ Hamlen kaydedildi</Text>
        <Text style={styles.actionHint}>Diğer rolleri bekliyoruz...</Text>
      </View>
    );
  }

  const prompts: Record<string, { title: string; hint: string; action: string }> = {
    vampir: { title: "🧛 Kimi öldüreceksin?", hint: "Vampir takımı bu gece bu kişiyi yer.", action: "kill" },
    doktor: { title: "⚕️ Kimi koruyorsun?", hint: "Bu kişi bu gece vampirden korunur (kendin de seçebilirsin).", action: "save" },
    falci: { title: "🔮 Kimin rolünü görmek istersin?", hint: "Bu kişinin gerçek rolünü öğreneceksin.", action: "investigate" },
    koylu: { title: "😴 Uyu", hint: "Bu gece görevin yok. Onaylayınca diğerlerini bekleyeceksin.", action: "sleep" },
    avci: { title: "😴 Uyu", hint: "Yeteneğin asılırsan tetiklenir. Onaylayınca beklersin.", action: "sleep" },
  };
  const p = prompts[role] || prompts.koylu;

  if (role === "koylu" || role === "avci") {
    return (
      <View style={[styles.card, styles.actionCard]}>
        <Text style={styles.actionTitle}>{p.title}</Text>
        <Text style={styles.actionHint}>{p.hint}</Text>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => send("night_action", { action: "sleep" })}
          testID="confirm-sleep-btn"
        >
          <Text style={styles.primaryBtnText}>UYKUYU ONAYLA</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.card, styles.actionCard]}>
      <Text style={styles.actionTitle}>{p.title}</Text>
      <Text style={styles.actionHint}>{p.hint}</Text>
      <View style={{ marginTop: 8 }}>
        {targets.map((t: any) => (
          <TouchableOpacity
            key={t.id}
            style={styles.targetBtn}
            onPress={() => send("night_action", { action: p.action, target_id: t.id })}
            testID={`target-${t.name}`}
          >
            <Text style={styles.targetText}>{t.name}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const ROLE_INFO_KEY_DOKTOR = "doktor";

function DayActions({ state, playerId, send }: any) {
  const me = state.players.find((p: any) => p.id === playerId);
  const canControl = me?.id === state.host_id || me?.is_narrator;
  return (
    <View style={[styles.card, styles.actionCard]}>
      <Text style={styles.actionTitle}>☀️ Gündüz oldu</Text>
      <Text style={styles.actionHint}>Konuş, tartış, kim vampir? Hazır olunca oylamaya geç.</Text>
      {canControl && (
        <TouchableOpacity style={styles.primaryBtn} onPress={() => send("start_voting")} testID="start-voting-btn">
          <Text style={styles.primaryBtnText}>OYLAMAYA GEÇ</Text>
        </TouchableOpacity>
      )}
      {!canControl && <Text style={[styles.actionHint, { marginTop: 12 }]}>Ev sahibi oylamayı başlatacak.</Text>}
    </View>
  );
}

function VotingActions({ state, playerId, send }: any) {
  const me = state.players.find((p: any) => p.id === playerId);
  const canControl = me?.id === state.host_id || me?.is_narrator;
  const canVote = me && me.alive && !me.is_narrator;
  const targets = state.players.filter((p: any) => p.alive && !p.is_narrator);

  return (
    <View style={[styles.card, styles.actionCard]}>
      <Text style={styles.actionTitle}>⚖️ Kimi asıyoruz?</Text>
      <Text style={styles.actionHint}>
        {canVote ? "Bir oyuncu seç veya pas geç. Tüm canlılar oy verince sonuç açıklanır." : "Sadece canlı oyuncular oy verebilir."}
      </Text>
      {canVote && (
        <View style={{ marginTop: 8 }}>
          {targets.map((t: any) => {
            const tally = state.vote_tally[t.id] || 0;
            const isMyVote = state.my_vote === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                style={[styles.targetBtn, isMyVote && styles.targetBtnActive]}
                onPress={() => send("vote", { target_id: t.id })}
                testID={`vote-${t.name}`}
              >
                <Text style={styles.targetText}>{t.name}{t.id === me.id ? "  (sen)" : ""}</Text>
                <Text style={styles.tallyText}>{tally} oy</Text>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity
            style={[styles.targetBtn, state.my_vote === "skip" && styles.targetBtnActive]}
            onPress={() => send("vote", { target_id: "skip" })}
            testID="vote-skip"
          >
            <Text style={styles.targetText}>🤷 Pas geç</Text>
          </TouchableOpacity>
        </View>
      )}
      {canControl && (
        <TouchableOpacity style={[styles.secondaryBtn, { marginTop: 14 }]} onPress={() => send("end_voting")} testID="end-voting-btn">
          <Text style={styles.secondaryBtnText}>OYLAMAYI BİTİR</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function EndView({ state }: any) {
  const router = useRouter();
  const isVampir = state.winner === "vampirler";
  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <View style={[styles.card, styles.endCard, { borderColor: isVampir ? theme.colors.primary : theme.colors.secondary }]}>
        <Text style={styles.endEmoji}>{isVampir ? "🧛" : "🌾"}</Text>
        <Text style={[styles.endTitle, { color: isVampir ? theme.colors.primary : theme.colors.secondary }]} testID="end-winner">
          {isVampir ? "VAMPİRLER KAZANDI" : "KÖYLÜLER KAZANDI"}
        </Text>
        <Text style={styles.endSub}>{state.day_number} gün sonra oyun bitti</Text>
      </View>

      <Text style={styles.sectionLabel}>NİHAİ ROLLER</Text>
      <View style={styles.card}>
        {state.players.filter((p: any) => !p.is_narrator).map((p: any) => (
          <View key={p.id} style={styles.playerRow}>
            <Text style={styles.playerName}>{!p.alive ? "💀 " : ""}{p.name}</Text>
            <Text style={[styles.playerSub, { color: ROLE_INFO[p.role]?.color, fontWeight: "700" }]}>
              {ROLE_INFO[p.role]?.emoji} {ROLE_INFO[p.role]?.label}
            </Text>
          </View>
        ))}
      </View>

      <Text style={styles.sectionLabel}>OLAY KAYDI</Text>
      <View style={styles.card}>
        {state.events.map((ev: string, i: number) => (
          <Text key={i} style={styles.eventLine}>{ev}</Text>
        ))}
      </View>

      <TouchableOpacity style={styles.primaryBtn} onPress={async () => { await storage.removeItem("vk_active_room"); router.replace("/"); }} testID="back-home-btn">
        <Text style={styles.primaryBtnText}>ANA EKRAN</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function ChatBox({ chat, send }: any) {
  const [text, setText] = useState("");
  return (
    <View>
      <Text style={styles.sectionLabel}>SOHBET</Text>
      <View style={styles.card}>
        <ScrollView style={{ maxHeight: 200 }}>
          {chat.length === 0 && <Text style={styles.eventLine}>Henüz mesaj yok.</Text>}
          {chat.map((m: any, i: number) => (
            <Text key={i} style={styles.chatLine}>
              <Text style={styles.chatFrom}>{m.from}: </Text>{m.text}
            </Text>
          ))}
        </ScrollView>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.chatRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Mesaj yaz..."
              placeholderTextColor={theme.colors.textMuted}
              style={styles.chatInput}
              maxLength={200}
              testID="chat-input"
            />
            <TouchableOpacity
              onPress={() => { if (text.trim()) { send("chat", { text }); setText(""); } }}
              style={styles.sendBtn}
              testID="chat-send-btn"
            >
              <Text style={styles.sendText}>➤</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </View>
    </View>
  );
}

function ErrorToast({ error, onClose }: any) {
  if (!error) return null;
  return (
    <View style={styles.toast} testID="error-toast">
      <Text style={styles.toastText}>{error}</Text>
      <TouchableOpacity onPress={onClose}><Text style={styles.toastClose}>✕</Text></TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.bg },
  scroll: { padding: 18, paddingBottom: 60 },
  header: {
    flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: theme.colors.borderSubtle, gap: 12,
  },
  leaveBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.colors.surface, alignItems: "center", justifyContent: "center" },
  leaveText: { color: theme.colors.textPrimary, fontSize: 16 },
  codeBox: { flex: 1, alignItems: "center" },
  codeLabel: { color: theme.colors.textMuted, fontSize: 9, letterSpacing: 2, fontWeight: "700" },
  codeValue: { color: theme.colors.textPrimary, fontSize: 22, fontWeight: "900", letterSpacing: 6 },
  statusBox: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.colors.surface, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  phaseLabel: { color: theme.colors.textPrimary, fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  sectionLabel: { color: theme.colors.textMuted, fontSize: 11, letterSpacing: 2, fontWeight: "700", marginTop: 18, marginBottom: 10 },
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.borderSubtle, padding: 16 },
  actionCard: { borderColor: theme.colors.borderAccent, ...theme.shadow.glow },
  actionTitle: { color: theme.colors.textPrimary, fontSize: 20, fontWeight: "800" },
  actionHint: { color: theme.colors.textSecondary, fontSize: 13, marginTop: 6, lineHeight: 19 },
  targetBtn: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    backgroundColor: theme.colors.surfaceElevated, paddingVertical: 14, paddingHorizontal: 16,
    borderRadius: theme.radius.md, marginTop: 8, borderWidth: 1, borderColor: theme.colors.borderSubtle,
  },
  targetBtnActive: { borderColor: theme.colors.primary, backgroundColor: "rgba(220,38,38,0.15)" },
  targetText: { color: theme.colors.textPrimary, fontSize: 15, fontWeight: "600" },
  tallyText: { color: theme.colors.textSecondary, fontSize: 12 },
  playerRow: { flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: theme.colors.borderSubtle },
  playerName: { color: theme.colors.textPrimary, fontSize: 15, fontWeight: "600" },
  playerSub: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 2 },
  cfgHint: { color: theme.colors.textSecondary, fontSize: 12, marginBottom: 10 },
  cfgRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.colors.borderSubtle },
  cfgLabel: { color: theme.colors.textPrimary, fontSize: 15 },
  cfgControls: { flexDirection: "row", alignItems: "center", gap: 14 },
  stepBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.colors.surfaceElevated, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.borderSubtle },
  stepText: { color: theme.colors.textPrimary, fontSize: 18, fontWeight: "800" },
  cfgValue: { color: theme.colors.textPrimary, fontSize: 18, fontWeight: "800", minWidth: 22, textAlign: "center" },
  smallBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: theme.colors.surfaceElevated, borderWidth: 1, borderColor: theme.colors.borderSubtle },
  smallBtnText: { color: theme.colors.textPrimary, fontSize: 11, fontWeight: "700" },
  primaryBtn: { backgroundColor: theme.colors.primary, paddingVertical: 16, borderRadius: theme.radius.lg, alignItems: "center", marginTop: 16, ...theme.shadow.glow },
  primaryBtnText: { color: "#fff", fontSize: 15, fontWeight: "800", letterSpacing: 2 },
  secondaryBtn: { backgroundColor: theme.colors.surfaceElevated, paddingVertical: 14, borderRadius: theme.radius.md, alignItems: "center", borderWidth: 1, borderColor: theme.colors.borderSubtle },
  secondaryBtnText: { color: theme.colors.textPrimary, fontSize: 14, fontWeight: "700", letterSpacing: 1 },
  btnSub: { color: "rgba(255,255,255,0.7)", fontSize: 11, marginTop: 4 },
  waitingBox: { alignItems: "center", marginTop: 22, padding: 18 },
  waitingText: { color: theme.colors.textSecondary, marginTop: 12, fontSize: 13 },
  roleBadge: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: theme.colors.surfaceElevated, padding: 16, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.borderAccent },
  revealInner: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 2 },
  revealDetail: { color: theme.colors.textMuted, fontSize: 10, letterSpacing: 1, marginTop: 4 },
  roleEmoji: { fontSize: 36 },
  roleBadgeLabel: { color: theme.colors.textMuted, fontSize: 10, letterSpacing: 2, fontWeight: "700" },
  roleBadgeName: { fontSize: 22, fontWeight: "900", marginTop: 2 },
  tapHint: { color: theme.colors.textSecondary, fontSize: 12 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", justifyContent: "center", padding: 28 },
  modalCard: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.xl, padding: 28, alignItems: "center", borderWidth: 1, borderColor: theme.colors.borderAccent },
  modalEmoji: { fontSize: 72 },
  modalRole: { fontSize: 32, fontWeight: "900", marginTop: 12 },
  modalDesc: { color: theme.colors.textSecondary, fontSize: 14, textAlign: "center", marginTop: 14, lineHeight: 22 },
  modalTeam: { color: theme.colors.textPrimary, fontSize: 13, fontWeight: "700", marginTop: 18 },
  eventLine: { color: theme.colors.textSecondary, fontSize: 12, lineHeight: 19, paddingVertical: 2 },
  chatLine: { color: theme.colors.textPrimary, fontSize: 13, paddingVertical: 3, lineHeight: 18 },
  chatFrom: { color: theme.colors.primary, fontWeight: "700" },
  chatRow: { flexDirection: "row", marginTop: 10, gap: 8 },
  chatInput: { flex: 1, backgroundColor: theme.colors.surfaceElevated, borderRadius: theme.radius.md, paddingHorizontal: 12, paddingVertical: 10, color: theme.colors.textPrimary, borderWidth: 1, borderColor: theme.colors.borderSubtle },
  sendBtn: { backgroundColor: theme.colors.primary, paddingHorizontal: 16, justifyContent: "center", borderRadius: theme.radius.md },
  sendText: { color: "#fff", fontSize: 16 },
  endCard: { alignItems: "center", padding: 32, borderWidth: 2 },
  endEmoji: { fontSize: 72 },
  endTitle: { fontSize: 28, fontWeight: "900", marginTop: 14, letterSpacing: -0.5, textAlign: "center" },
  endSub: { color: theme.colors.textSecondary, fontSize: 13, marginTop: 8 },
  errorBig: { color: theme.colors.danger, fontSize: 16, padding: 24, textAlign: "center" },
  toast: { position: "absolute", bottom: 30, left: 18, right: 18, backgroundColor: theme.colors.primary, padding: 14, borderRadius: theme.radius.md, flexDirection: "row", alignItems: "center", gap: 10, ...theme.shadow.elevated },
  toastText: { color: "#fff", fontSize: 13, flex: 1, fontWeight: "600" },
  toastClose: { color: "#fff", fontSize: 18, fontWeight: "700" },
});
