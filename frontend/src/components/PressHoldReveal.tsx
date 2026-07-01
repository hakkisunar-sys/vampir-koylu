import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View, Pressable } from "react-native";
import * as Haptics from "expo-haptics";
import { theme } from "@/src/theme";

const HOLD_MS = 900;

type Props = {
  lockedTitle: string;
  lockedHint?: string;
  children: React.ReactNode;
  testID?: string;
  accent?: string;
};

/**
 * Basılı-tut reveal. Kullanıcı kartı basılı tuttuğu sürece içeriği açar.
 * HOLD_MS boyunca basılı tutunca "açılır", bırakınca hemen tekrar kilitlenir.
 * Amaç: rol gibi hassas bilgilerin yanındaki başka bir oyuncuya gösterilmesini engellemek.
 */
export default function PressHoldReveal({ lockedTitle, lockedHint, children, testID, accent }: Props) {
  const [revealed, setRevealed] = useState(false);
  const [holding, setHolding] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const anim = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    return () => { if (anim.current) anim.current.stop(); };
  }, []);

  function onPressIn() {
    setHolding(true);
    progress.setValue(0);
    anim.current = Animated.timing(progress, {
      toValue: 1,
      duration: HOLD_MS,
      useNativeDriver: false,
    });
    anim.current.start(({ finished }) => {
      if (finished) {
        setRevealed(true);
        try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); } catch {}
      }
    });
  }

  function onPressOut() {
    setHolding(false);
    setRevealed(false);
    if (anim.current) anim.current.stop();
    Animated.timing(progress, { toValue: 0, duration: 200, useNativeDriver: false }).start();
  }

  const barWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });
  const accentColor = accent || theme.colors.primary;

  return (
    <Pressable
      testID={testID}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={({ pressed }) => [
        styles.card,
        { borderColor: revealed ? accentColor : theme.colors.borderAccent },
        pressed && { transform: [{ scale: 0.98 }] },
      ]}
    >
      {!revealed && (
        <View style={styles.lockedInner}>
          <Text style={styles.lockIcon}>{holding ? "🔓" : "🔒"}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.lockedTitle}>{lockedTitle}</Text>
            <Text style={styles.lockedHint}>{lockedHint || "Kartı basılı tut, bırakınca kapanır."}</Text>
          </View>
        </View>
      )}
      {revealed && <View>{children}</View>}
      <View style={styles.progressTrack}>
        <Animated.View style={[styles.progressFill, { width: barWidth, backgroundColor: accentColor }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surfaceElevated,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    padding: 18,
    overflow: "hidden",
  },
  lockedInner: { flexDirection: "row", alignItems: "center", gap: 14 },
  lockIcon: { fontSize: 32 },
  lockedTitle: { color: theme.colors.textPrimary, fontSize: 15, fontWeight: "800", letterSpacing: 1 },
  lockedHint: { color: theme.colors.textSecondary, fontSize: 12, marginTop: 4 },
  progressTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  progressFill: { height: 3 },
});
