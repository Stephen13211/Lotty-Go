import Icon from "@react-native-vector-icons/material-design-icons";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/lib/auth";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";

type WalletEntry = {
  id: string;
  entry_type: string;
  amount: number;
  description: string;
  created_at: string;
};

async function loadWallet(riderId: string) {
  const [walletResult, ledgerResult] = await Promise.all([
    supabase.from("rider_wallets").select("balance,currency").eq("rider_id", riderId).maybeSingle(),
    supabase.from("rider_wallet_ledger").select("id,entry_type,amount,description,created_at").eq("rider_id", riderId).order("created_at", { ascending: false }).limit(50),
  ]);
  if (walletResult.error) throw walletResult.error;
  if (ledgerResult.error) throw ledgerResult.error;
  return {
    balance: Number(walletResult.data?.balance ?? 0),
    currency: walletResult.data?.currency ?? "ZAR",
    entries: (ledgerResult.data ?? []) as WalletEntry[],
  };
}

function money(value: number) {
  return new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(value);
}

function label(type: string) {
  if (type === "cashback_credit") return "Ride cashback";
  if (type === "refund_reversal") return "Refund adjustment";
  if (type === "wallet_redemption") return "Wallet used";
  return "Wallet adjustment";
}

export default function RiderWallet() {
  const insets = useSafeAreaInsets();
  const { session, configured } = useAuth();
  const riderId = session?.user.id;
  const query = useQuery({
    queryKey: ["rider-wallet", riderId],
    queryFn: () => loadWallet(riderId!),
    enabled: configured && !!riderId,
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface, paddingTop: insets.top }}>
      <View style={styles.header}>
        <Text style={styles.title}>Ride Wallet</Text>
        <Text style={styles.subtitle}>Your Lotty Go cashback and ride credits</Text>
      </View>

      <View style={styles.balanceCard}>
        <View style={styles.balanceTop}>
          <Icon name="wallet-outline" size={23} color={colors.brandPrimary} />
          <Text style={styles.balanceLabel}>AVAILABLE BALANCE</Text>
        </View>
        {query.isLoading ? (
          <ActivityIndicator color={colors.brandPrimary} style={{ alignSelf: "flex-start", marginTop: spacing.md }} />
        ) : (
          <Text style={styles.balance}>{money(query.data?.balance ?? 0)}</Text>
        )}
        <Text style={styles.note}>Earn 5% cashback on eligible completed card-paid rides. Cashback is stored as Lotty Go ride credit and is not withdrawable.</Text>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Wallet activity</Text>
        <Text style={styles.count}>Latest 50 entries</Text>
      </View>

      {query.isError ? (
        <View style={styles.empty}>
          <Icon name="alert-circle-outline" size={32} color={colors.error} />
          <Text style={styles.emptyTitle}>Wallet could not load</Text>
          <Text style={styles.emptyText}>Please check your connection and try again.</Text>
        </View>
      ) : query.isLoading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={query.data?.entries ?? []}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => query.refetch()} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Icon name="wallet-giftcard" size={36} color={colors.muted} />
              <Text style={styles.emptyTitle}>No wallet activity yet</Text>
              <Text style={styles.emptyText}>Your cashback will appear here after an eligible ride is completed and its card payment is confirmed.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.entry}>
              <View style={styles.entryIcon}>
                <Icon name={item.amount >= 0 ? "gift-outline" : "refresh"} size={20} color={item.amount >= 0 ? colors.success : colors.warning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.entryTitle}>{label(item.entry_type)}</Text>
                <Text style={styles.entryDescription}>{item.description}</Text>
                <Text style={styles.entryDate}>{new Date(item.created_at).toLocaleDateString("en-ZA")}</Text>
              </View>
              <Text style={[styles.amount, { color: item.amount >= 0 ? colors.success : colors.error }]}>
                {item.amount >= 0 ? "+" : "−"}{money(Math.abs(Number(item.amount)))}
              </Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  title: { color: colors.onSurface, fontSize: 27, fontWeight: "900" },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 4 },
  balanceCard: { marginHorizontal: spacing.lg, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: "#171611", borderWidth: 1, borderColor: "#806A30" },
  balanceTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  balanceLabel: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  balance: { color: colors.onSurface, fontSize: 34, fontWeight: "900", marginTop: spacing.md },
  note: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: spacing.sm },
  sectionHeader: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: colors.onSurface, fontSize: 16, fontWeight: "800" },
  count: { color: colors.muted, fontSize: 11 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.sm },
  emptyTitle: { color: colors.onSurface, fontWeight: "800", fontSize: 15, textAlign: "center" },
  emptyText: { color: colors.muted, fontSize: 12, textAlign: "center", lineHeight: 18 },
  entry: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  entryIcon: { width: 38, height: 38, borderRadius: radius.pill, backgroundColor: "#242117", alignItems: "center", justifyContent: "center" },
  entryTitle: { color: colors.onSurface, fontWeight: "800", fontSize: 13 },
  entryDescription: { color: colors.muted, fontSize: 11, marginTop: 2 },
  entryDate: { color: colors.muted, fontSize: 10, marginTop: 4 },
  amount: { fontSize: 12, fontWeight: "900" },
});
