import Icon from "@react-native-vector-icons/material-design-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "@/src/theme";

export default function AddCard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[s.root, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <View style={s.icon}><Icon name="credit-card-check-outline" size={36} color={colors.brandPrimary}/></View>
      <Text style={s.title}>Cards save automatically</Text>
      <Text style={s.body}>You do not need to make a separate payment to add a card. Choose card when paying for your next Lotty Go ride. After Paystack successfully captures the ride payment, Lotty Go will save the card automatically if Paystack confirms it can be reused.</Text>
      <View style={s.secure}>
        <Icon name="shield-check-outline" size={20} color={colors.brandPrimary}/>
        <Text style={s.secureText}>Your card details are entered securely through Paystack. Lotty Go never receives or stores your full card number or CVV.</Text>
      </View>
      <View style={s.notice}>
        <Text style={s.noticeText}>Your ride will be charged normally. There is no separate R5 card-verification hold. If Paystack does not mark the card as reusable, it will not appear in your saved cards.</Text>
      </View>
      <Pressable onPress={() => router.back()} style={s.button}>
        <Text style={s.buttonText}>Got it</Text>
      </Pressable>
      <Pressable onPress={() => router.push("/")} style={s.cancel}><Text style={s.cancelText}>Back to home</Text></Pressable>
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
  button:{minHeight:54,borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},
  buttonText:{fontSize:15,fontWeight:"900",color:"#17130A"},
  cancel:{minHeight:42,alignItems:"center",justifyContent:"center"},
  cancelText:{fontSize:13,fontWeight:"800",color:colors.muted}
});
