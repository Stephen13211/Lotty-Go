import Icon from "@react-native-vector-icons/material-design-icons";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";

export default function AddCard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const startVerification = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("paystack-add-card", { body: {} });
      if (invokeError) {
        let message = invokeError.message;
        const context = (invokeError as any).context;
        if (context && typeof context.json === "function") {
          try {
            const body = await context.json();
            if (typeof body?.error === "string" && body.error.trim()) message = body.error;
            else if (typeof body?.message === "string" && body.message.trim()) message = body.message;
          } catch { /* Keep the original invocation error. */ }
        }
        throw new Error(message);
      }
      if (data?.error) throw new Error(data.error);
      if (typeof data?.authorization_url !== "string" || !data.authorization_url.startsWith("https://checkout.paystack.com/")) {
        throw new Error("Paystack did not return a secure card-verification page.");
      }
      await Linking.openURL(data.authorization_url);
    } catch (e: any) {
      setError(e?.message ?? "Could not open secure card verification. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[s.root, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <View style={s.icon}><Icon name="credit-card-plus-outline" size={36} color={colors.brandPrimary}/></View>
      <Text style={s.title}>Add a card</Text>
      <Text style={s.body}>Securely verify your card with Paystack and save it for quicker payments on future Lotty Go rides.</Text>
      <View style={s.secure}>
        <Icon name="shield-check-outline" size={20} color={colors.brandPrimary}/>
        <Text style={s.secureText}>Your card details are entered on Paystack's secure checkout. Lotty Go does not receive or store your full card number or CVV.</Text>
      </View>
      <View style={s.notice}>
        <Text style={s.noticeText}>Your bank may temporarily place a R5 authorisation hold to verify your card. This is not a purchase or a fare charge. The hold is released after verification, although your bank may take a little time to show the release.</Text>
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Pressable onPress={startVerification} disabled={busy} style={({ pressed }) => [s.button, (pressed || busy) && { opacity: 0.82 }]}>
        {busy ? <ActivityIndicator color="#17130A"/> : <Text style={s.buttonText}>Continue securely</Text>}
      </Pressable>
      <Pressable onPress={() => router.back()} style={s.cancel}><Text style={s.cancelText}>Cancel</Text></Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  root:{flex:1,backgroundColor:colors.surface,paddingHorizontal:spacing.xl,justifyContent:"center",gap:spacing.lg},
  icon:{width:76,height:76,borderRadius:radius.pill,backgroundColor:colors.brandTertiary,alignItems:"center",justifyContent:"center",alignSelf:"center"},
  title:{fontSize:27,fontWeight:"900",color:colors.onSurface,textAlign:"center"},
  body:{fontSize:14,lineHeight:21,color:colors.onSurfaceSecondary,textAlign:"center"},
  secure:{flexDirection:"row",alignItems:"flex-start",gap:spacing.sm,padding:spacing.md,backgroundColor:"#171D18",borderRadius:radius.md},
  secureText:{flex:1,fontSize:12,lineHeight:18,color:colors.onSurfaceSecondary},
  notice:{padding:spacing.md,borderRadius:radius.md,backgroundColor:"#1D180E",borderWidth:1,borderColor:"#55451E"},
  noticeText:{fontSize:11,lineHeight:17,color:colors.muted},
  error:{fontSize:12,lineHeight:18,color:colors.error,textAlign:"center"},
  button:{minHeight:54,borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},
  buttonText:{fontSize:15,fontWeight:"900",color:"#17130A"},
  cancel:{minHeight:42,alignItems:"center",justifyContent:"center"},
  cancelText:{fontSize:13,fontWeight:"800",color:colors.muted}
});
