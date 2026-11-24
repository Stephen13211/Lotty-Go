
import Icon from "@react-native-vector-icons/material-design-icons";
import { useQuery } from "@tanstack/react-query";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/lib/auth";
import { listMyRides, type Ride } from "@/src/lib/rides";
import { colors, radius, spacing } from "@/src/theme";
import RateTrip from "@/src/components/RateTrip";
import {
  initiateCardPayment,
  initiateStitchTestPayment,
} from "@/src/lib/payments";

const STATUS: Record<string, string> = {
  requested: colors.warning,
  accepted: "#1976D2",
  in_progress: colors.brandPrimary,
  completed: colors.success,
  cancelled: colors.error,
};

export default function Trips() {
  const insets = useSafeAreaInsets();
  const { configured, session } = useAuth();

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["my-rides"],
    queryFn: listMyRides,
    enabled: configured,
    refetchInterval: 5000,
  });

  const render = ({ item }: { item: Ride }) => (
    <View style={s.card}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <Icon name="map-marker-outline" size={18} color={colors.brandPrimary} />
        <Text
          style={{ flex: 1, fontWeight: "700", color: colors.onSurface }}
          numberOfLines={1}
        >
          {item.dropoff_address}
        </Text>
      </View>

      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: spacing.sm,
        }}
      >
        <Text style={{ color: colors.muted, fontSize: 13 }}>
          R{item.fare} · {item.distance_km} km
        </Text>

        <View style={[s.pill, { backgroundColor: STATUS[item.status] ?? colors.muted }]}>
          <Text
            style={{
              color: "#fff",
              fontSize: 11,
              fontWeight: "700",
              textTransform: "capitalize",
            }}
          >
            {item.status.replace("_", " ")}
          </Text>
        </View>
      </View>

      {item.status === "completed" &&
      item.payment_method === "card" &&
      item.payment_status !== "paid" ? (
        <>
          <Pressable
            style={s.payButton}
            onPress={async () => {
              try {
                const result = await initiateCardPayment(item.id);

                if ("already_paid" in result) {
                  await refetch();
                  return;
                }

                await Linking.openURL(result.authorization_url);
              } catch (e: any) {
                Alert.alert(
                  "Payment could not start",
                  e?.message ?? "Please try again."
                );
              }
            }}
          >
            <Text style={s.payButtonText}>
              Pay securely with Paystack · R{Number(item.fare).toFixed(2)}
            </Text>
          </Pressable>

          <Pressable
            style={s.stitchButton}
            onPress={async () => {
              try {
                const result = await initiateStitchTestPayment(item.id);
                await Linking.openURL(result.checkout_url);
              } catch (e: any) {
                Alert.alert(
                  "Stitch test payment could not start",
                  e?.message ?? "Please try again."
                );
              }
            }}
          >
            <Text style={s.stitchButtonText}>
              Pay with Stitch (TEST) · R{Number(item.fare).toFixed(2)}
            </Text>
          </Pressable>
        </>
      ) : null}

      {item.status === "completed" &&
      item.payment_method === "card" &&
      item.payment_status === "paid" ? (
        <Text style={s.paid}>Card payment confirmed</Text>
      ) : null}

      {item.status === "completed" && session?.user.id ? (
        <RateTrip rideId={item.id} />
      ) : null}
    </View>
  );

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.surface,
        paddingTop: insets.top,
      }}
    >
      <View
        style={{
          padding: spacing.lg,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.divider,
        }}
      >
        <Text style={{ fontSize: 28, fontWeight: "800", color: colors.onSurface }}>
          Your trips
        </Text>
      </View>

      {!configured ? (
        <View style={s.empty}>
          <Icon name="database-off-outline" size={48} color={colors.muted} />
          <Text style={s.emptyText}>Add Supabase keys in .env</Text>
        </View>
      ) : isLoading ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.brandPrimary} />
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(r) => r.id}
          renderItem={render}
          contentContainerStyle={{
            padding: spacing.lg,
            gap: spacing.md,
          }}
          refreshControl={
            <RefreshControl
              refreshing={isFetching}
              onRefresh={async () => {
                await refetch();
              }}
            />
          }
          ListEmptyComponent={
            <View style={s.empty}>
              <Icon name="car-off" size={48} color={colors.muted} />
              <Text style={s.emptyText}>No trips yet</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: "#151517",
    borderWidth: 1,
    borderColor: "#39301B",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 3,
  },
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  empty: {
    alignItems: "center",
    padding: spacing.xxl,
    gap: spacing.md,
  },
  payButton: {
    minHeight: 46,
    marginTop: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: "#D4AF37",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  payButtonText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "900",
  },
  stitchButton: {
    minHeight: 46,
    marginTop: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: "#5B4BC4",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  stitchButtonText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "900",
  },
  paid: {
    color: colors.success,
    fontSize: 12,
    fontWeight: "900",
    marginTop: spacing.md,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
  },
});
