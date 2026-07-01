// Gothic Vampire Village theme constants
export const theme = {
  colors: {
    bg: "#09050A",
    surface: "#120A16",
    surfaceElevated: "#1C1014",
    primary: "#DC2626",
    primaryHover: "#991B1B",
    secondary: "#F59E0B",
    secondaryHover: "#D97706",
    textPrimary: "#F3F2F1",
    textSecondary: "#A19D9C",
    textMuted: "#6B6464",
    borderSubtle: "rgba(255, 255, 255, 0.08)",
    borderAccent: "rgba(220, 38, 38, 0.35)",
    success: "#10B981",
    danger: "#DC2626",
    night: "#1a0a0d",
    day: "#2a1f0a",
  },
  radius: { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 },
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 },
  shadow: {
    elevated: {
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.7,
      shadowRadius: 24,
      elevation: 12,
    },
    glow: {
      shadowColor: "#DC2626",
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.6,
      shadowRadius: 18,
      elevation: 10,
    },
  },
} as const;

export const ROLE_INFO: Record<string, { label: string; emoji: string; desc: string; team: "vampir" | "koylu"; color: string }> = {
  vampir: { label: "Vampir", emoji: "🧛", desc: "Her gece bir köylüyü öldür. Diğer vampirleri tanırsın.", team: "vampir", color: "#DC2626" },
  koylu: { label: "Köylü", emoji: "👨‍🌾", desc: "Gündüz tartışarak vampirleri bul ve oyla.", team: "koylu", color: "#F59E0B" },
  doktor: { label: "Doktor", emoji: "⚕️", desc: "Her gece bir kişiyi vampirden koru (kendin dahil).", team: "koylu", color: "#10B981" },
  falci: { label: "Falcı", emoji: "🔮", desc: "Her gece bir kişinin gerçek rolünü öğren.", team: "koylu", color: "#8B5CF6" },
  avci: { label: "Avcı", emoji: "🏹", desc: "Asılırsan ölmeden önce birini yanında götür.", team: "koylu", color: "#F59E0B" },
};
