import Icon from "@react-native-vector-icons/material-design-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { advanceRideDispatch } from "@/src/lib/rides";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";

type State = "checking" | "matching" | "failed" | "timeout";

export default function PaymentResult() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { ride_id } = useLocalSearchParams<{ ride_id?: string }>();
  const [state, setState] = useState<State>("checking");
  const [detail, setDetail] = useState("Waiting for Paystack to confirm the card authorisation. No driver will be contacted until it is confirmed.");

  useEffect(() => {
    if (typeof ride_id !== "string" || !ride_id) {
      setState("failed");
      setDetail("We could not identify the ride linked to this card authorisation. Please return to booking and check your ride status.");
      return;
    }
    let active = true;
    let attempts = 0;
    let dispatchStarted = false;
    const check = async () => {
      if (!active) return;
      attempts += 1;
      try {
        const { data, error } = await supabase.from("rides")
          .select("id,status,payment_status")
          .eq("id", ride_id)
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Ride request could not be found.");
        if (data.payment_status === "reserved" && data.status === "requested") {
          if (!dispatchStarted) {
            dispatchStarted = true;
            await advanceRideDispatch(ride_id);
          }
          if (active) {
            setState("matching");
            setDetail("Your card has been authorised. Lotty Go is now looking for a driver.");
          }
          return;
        }
        if (["payment_failed", "failed", "capture_failed"].includes(String(data.payment_status))) {
          if (active) {
            setState("failed");
            setDetail("Your card was not authorised. No driver search was started and no ride payment was captured.");
          }
          return;
        }
        if (data.status === "cancelled") {
          if (active) {
            setState("failed");
            setDetail("This ride request was cancelled. Any successful temporary card hold will be released.");
          }
          return;
        }
      } catch (error: any) {
        if (active && attempts >= 3) setDetail(error?.message ?? "Still checking the payment status.");
      }
      if (active && attempts < 45) {
        setTimeout(check, 2000);
      } else if (active) {
        setState("timeout");
        setDetail("Paystack has not confirmed the authorisation yet. Please don't try paying again. Check your rides before starting another booking.");
      }
    };
    void check();
    return () => { active = false; };
  }, [ride_id]);

  const goToRide = () => router.replace("/(rider)/trips");
  const goBack = () => router.replace("/(rider)");
  return <View style={[s.root, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
    <View style={s.icon}><Icon name={state === "failed" ? "credit-card-off-outline" : state === "matching" ? "check-circle-outline" : "credit-card-check-outline"} size={42} color={colors.brandPrimary}/></View>
    <Text style={s.title}>{state === "matching" ? "Card authorised" : state === "failed" ? "Card not authorised" : state === "timeout" ? "Still confirming" : "Confirming your card"}</Text>
    {state === "checking" ? <ActivityIndicator color={colors.brandPrimary} size="large"/> : null}
    <Text style={s.body}>{detail}</Text>
    {state === "matching" ? <Pressable onPress={goToRide} style={s.button}><Text style={s.buttonText}>View driver search</Text></Pressable> : null}
    {state === "failed" ? <Pressable onPress={goBack} style={s.button}><Text style={s.buttonText}>Back to booking</Text></Pressable> : null}
    {state === "timeout" ? <Pressable onPress={goToRide} style={s.button}><Text style={s.buttonText}>Check my rides</Text></Pressable> : null}
  </View>;
}
const s=StyleSheet.create({
 root:{flex:1,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center",padding:spacing.xl,gap:spacing.lg},
 icon:{width:88,height:88,borderRadius:radius.pill,backgroundColor:colors.brandTertiary,alignItems:"center",justifyContent:"center"},
 title:{fontSize:25,fontWeight:"900",color:colors.onSurface,textAlign:"center"},
 body:{fontSize:14,color:colors.muted,lineHeight:21,textAlign:"center"},
 button:{minHeight:52,width:"100%",borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},
 buttonText:{color:"#fff",fontSize:15,fontWeight:"900"}
});
