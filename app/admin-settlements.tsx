import { useQuery,useQueryClient } from "@tanstack/react-query";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/lib/auth";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";
export default function AdminSettlements(){
 const insets=useSafeAreaInsets();const {session}=useAuth();const qc=useQueryClient();const admin=session?.user.app_metadata?.role==="admin";
 const {data:refunds=[],isLoading:refundLoading,error:refundError}=useQuery({queryKey:["admin-pending-refunds"],enabled:admin,queryFn:async()=>{const {data,error}=await supabase.from("rides").select("id,fare,refund_amount,refund_status,payment_method,status").eq("payment_method","card").eq("refund_status","pending").order("created_at",{ascending:false});if(error)throw error;return data;}});
 const refresh=async()=>{await qc.invalidateQueries({queryKey:["admin-pending-refunds"]});};
 const refund=async(rideId:string,amount:number)=>{try{const {data,error}=await supabase.functions.invoke("paystack-refund",{body:{ride_id:rideId,amount,reason:"Lotty Go cancellation refund"}});if(error)throw error;if(data?.error)throw new Error(data.error);await refresh();Alert.alert("Refund submitted",data?.message??"The refund request was sent to Paystack. Check the status in Paystack and this screen.");}catch(e:any){Alert.alert("Refund not submitted",e?.message??"Please check Paystack and try again.");}};
 if(!admin)return <View style={s.center}><Text style={s.title}>Admin access required</Text></View>;
 return <ScrollView style={{flex:1,backgroundColor:colors.surface}} contentContainerStyle={{padding:spacing.xl,paddingTop:insets.top+spacing.lg,gap:spacing.md}}>
  <Text style={s.title}>Payments and refunds</Text>
  <Text style={s.section}>CARD REFUNDS NEEDING ACTION</Text>
  {refundLoading?<ActivityIndicator color={colors.brandPrimary}/>:refundError?<Text style={s.sub}>Could not load refunds: {(refundError as Error).message}</Text>:refunds.length===0?<Text style={s.sub}>No card refunds are waiting for submission.</Text>:refunds.map((r:any)=><View key={r.id} style={s.card}>
   <Text style={s.fare}>Refund R{Number(r.refund_amount).toFixed(2)}</Text><Text style={s.sub}>Ride: {r.id}</Text><Text style={s.sub}>Ride status: {r.status}</Text>
   <Pressable onPress={()=>Alert.alert("Submit refund to Paystack?",`This will request a R${Number(r.refund_amount).toFixed(2)} refund for this card ride. Paystack may take additional business days to return the funds.`,[{text:"Cancel",style:"cancel"},{text:"Submit refund",onPress:()=>refund(r.id,Number(r.refund_amount))}])} style={s.button}><Text style={s.buttonText}>Submit refund</Text></Pressable>
  </View>)}
  <Text style={s.section}>COMMISSION POLICY</Text>
  <Text style={s.sub}>Card rides: Lotty Go receives 20% and the driver receives 80%. Cash rides: the driver keeps 100% of the fare and owes no commission to Lotty Go.</Text>
 </ScrollView>;
}
const s=StyleSheet.create({center:{flex:1,alignItems:"center",justifyContent:"center"},title:{fontSize:27,fontWeight:"900",color:colors.onSurface},section:{fontSize:11,fontWeight:"900",letterSpacing:1,color:colors.muted,marginTop:spacing.lg},sub:{fontSize:12,color:colors.muted,lineHeight:18},card:{padding:spacing.md,borderRadius:radius.lg,backgroundColor:"#151517",gap:spacing.sm},fare:{fontWeight:"900",fontSize:17,color:colors.onSurface},button:{minHeight:44,borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},buttonText:{color:"#fff",fontWeight:"900"}});
