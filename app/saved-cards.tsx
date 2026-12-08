import Icon from "@react-native-vector-icons/material-design-icons";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";

type SavedCard = {
  id: string;
  last4: string;
  exp_month: string | null;
  exp_year: string | null;
  brand: string | null;
  card_type: string | null;
  bank: string | null;
  reusable: boolean;
  is_default: boolean;
};

export default function SavedCards() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [cards, setCards] = useState<SavedCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("paystack-saved-cards", { body: { action: "list" } });
      if (error) throw error;
      setCards(data?.cards ?? []);
    } catch (e: any) {
      Alert.alert("Payment methods", e?.message ?? "Could not load saved cards.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const action = async (card: SavedCard, kind: "delete" | "default") => {
    Alert.alert(
      kind === "delete" ? "Remove card" : "Default card",
      kind === "delete" ? "Remove this saved card?" : "Make this your default card?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: kind === "delete" ? "Remove" : "Set default",
          onPress: async () => {
            setBusy(true);
            try {
              const { data, error } = await supabase.functions.invoke("paystack-saved-cards", { body: { action: kind, card_id: card.id } });
              if (error) throw error;
              if (data?.error) throw new Error(data.error);
              await load();
            } catch (e: any) {
              Alert.alert("Could not update card", e?.message ?? "Please try again.");
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.surface }} contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + spacing.lg, gap: spacing.lg }}>
      <Text style={s.title}>Payment methods</Text>
      <Text style={s.body}>Add a card securely with Paystack to use it for future Lotty Go rides. Only cards Paystack confirms as reusable can be saved.</Text>
      <Pressable onPress={() => router.push("/add-card")} disabled={busy} style={s.add}>
        <Icon name="plus" size={19} color={colors.onBrandPrimary} />
        <Text style={s.addText}>Add card</Text>
      </Pressable>
      <View style={s.notice}>
        <Icon name="shield-check-outline" size={20} color={colors.brandPrimary} />
        <Text style={s.note}>Your bank may temporarily place a R5 authorisation hold to verify your card. This is not a purchase or a fare charge. The hold is released after verification, although your bank may take a little time to show the release.</Text>
      </View>
      <Text style={s.heading}>SAVED CARDS</Text>
      {loading ? <ActivityIndicator color={colors.brandPrimary} /> : cards.length === 0 ? (
        <View style={s.empty}>
          <Icon name="credit-card-outline" size={32} color={colors.muted} />
          <Text style={s.emptyTitle}>No saved cards yet</Text>
          <Text style={s.note}>Your saved cards will appear here after verification.</Text>
        </View>
      ) : cards.map(card => (
        <View key={card.id} style={s.card}>
          <View style={s.cardTop}>
            <Icon name="credit-card" size={27} color={colors.brandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={s.cardName}>{(card.brand ?? card.card_type ?? "Bank card").toUpperCase()} •••• {card.last4}</Text>
              <Text style={s.note}>Expires {card.exp_month ?? "--"}/{card.exp_year ?? "----"}{card.bank ? " · " + card.bank : ""}</Text>
            </View>
            {card.is_default ? <Text style={s.default}>DEFAULT</Text> : null}
          </View>
          <View style={s.actions}>
            {!card.is_default ? <Pressable onPress={() => action(card, "default")} disabled={busy} style={s.action}><Text style={s.actionText}>Make default</Text></Pressable> : null}
            <Pressable onPress={() => action(card, "delete")} disabled={busy} style={s.action}><Text style={[s.actionText, { color: colors.error }]}>Remove</Text></Pressable>
          </View>
        </View>
      ))}
      <Pressable onPress={load} style={s.refresh}>
        <Icon name="refresh" size={18} color={colors.brandPrimary} />
        <Text style={s.refreshText}>Refresh cards</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 28, fontWeight: "900", color: colors.onSurface },
  body: { fontSize: 14, lineHeight: 21, color: colors.onSurfaceSecondary },
  add: { minHeight: 54, borderRadius: radius.pill, backgroundColor: colors.brandPrimary, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: spacing.sm },
  addText: { color: colors.onBrandPrimary, fontWeight: "900" },
  heading: { fontSize: 11, fontWeight: "900", letterSpacing: 1, color: colors.muted },
  card: { backgroundColor: "#151517", borderWidth: 1, borderColor: "#55451E", borderRadius: radius.lg, padding: spacing.md, gap: spacing.md },
  cardTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  cardName: { fontWeight: "900", color: colors.onSurface },
  note: { fontSize: 12, lineHeight: 18, color: colors.muted, flex: 1 },
  default: { fontSize: 10, fontWeight: "900", color: colors.brandPrimary },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider, paddingTop: spacing.sm },
  action: { padding: spacing.xs },
  actionText: { fontSize: 12, fontWeight: "800", color: colors.brandPrimary },
  empty: { alignItems: "center", padding: spacing.xl, gap: spacing.sm, borderRadius: radius.lg, backgroundColor: "#151517" },
  emptyTitle: { fontWeight: "900", color: colors.onSurface },
  notice: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", padding: spacing.md, backgroundColor: "#1D180E", borderRadius: radius.md },
  refresh: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  refreshText: { fontWeight: "800", color: colors.brandPrimary },
});
