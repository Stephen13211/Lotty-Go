import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/lib/auth";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";

const categories=[[ "trip_issue","Trip issue" ],[ "driver_conduct","Driver conduct" ],[ "rider_conduct","Rider conduct" ],[ "fare_or_fee","Fare or fee" ],[ "lost_item","Lost item" ],[ "safety","Safety concern" ],[ "other","Other" ]] as const;
type SupportReport={id:string;category:string;details:string;status:string;admin_notes:string|null;created_at:string};

export default function ReportIssue(){
 const insets=useSafeAreaInsets();const router=useRouter();const {rideId}=useLocalSearchParams<{rideId?:string}>();const {session}=useAuth();
 const [category,setCategory]=useState<string>("trip_issue");const [details,setDetails]=useState("");const [busy,setBusy]=useState(false);const [reports,setReports]=useState<SupportReport[]>([]);const [loadingReports,setLoadingReports]=useState(true);
 const loadReports=useCallback(async()=>{if(!session){setReports([]);setLoadingReports(false);return;}setLoadingReports(true);try{const {data,error}=await supabase.from("ride_support_reports").select("id,category,details,status,admin_notes,created_at").eq("reporter_id",session.user.id).order("created_at",{ascending:false}).limit(30);if(error)throw error;setReports((data??[]) as SupportReport[]);}catch(e:any){Alert.alert("Support requests",e?.message??"Could not load your support requests.");}finally{setLoadingReports(false);}},[session?.user.id]);
 useEffect(()=>{loadReports();},[loadReports]);
 const submit=async()=>{if(!session)return;if(details.trim().length<5){Alert.alert("Add details","Please describe the issue in at least five characters.");return;}setBusy(true);try{const {error}=await supabase.rpc("submit_ride_support_report",{p_ride_id:rideId??null,p_category:category,p_details:details.trim()});if(error)throw error;setDetails("");await loadReports();Alert.alert("Report submitted","Your request has been sent to Lotty Go support. You can check replies below.");}catch(e:any){Alert.alert("Could not submit report",e?.message??"Please try again.");}finally{setBusy(false);}};
 return <ScrollView style={{flex:1,backgroundColor:colors.surface}} contentContainerStyle={{padding:spacing.xl,paddingTop:insets.top+spacing.lg,paddingBottom:insets.bottom+spacing.xl,gap:spacing.md}}>
  <Text style={s.title}>Help and support</Text><Text style={s.sub}>Send a message to the Lotty Go support team. We will post our response in your support requests below.</Text>
  <Text style={s.label}>WHAT IS THIS ABOUT?</Text>
  <View style={{gap:spacing.xs}}>{categories.map(([value,label])=><Pressable key={value} onPress={()=>setCategory(value)} style={[s.option,category===value&&s.selected]}><Text style={{color:category===value?colors.brandPrimary:colors.onSurface,fontWeight:"800"}}>{label}</Text></Pressable>)}</View>
  <Text style={s.label}>MESSAGE</Text><TextInput value={details} onChangeText={setDetails} multiline maxLength={3000} placeholder="Tell us how we can help…" placeholderTextColor={colors.muted} style={s.textarea}/>
  <Pressable onPress={submit} disabled={busy} style={[s.button,busy&&{opacity:0.6}]}><Text style={s.buttonText}>{busy?"Sending…":"Send to support"}</Text></Pressable>
  <View style={s.sectionHead}><Text style={s.sectionTitle}>YOUR SUPPORT REQUESTS</Text><Pressable onPress={loadReports}><Text style={s.refresh}>Refresh</Text></Pressable></View>
  {loadingReports?<ActivityIndicator color={colors.brandPrimary}/>:reports.length===0?<Text style={s.sub}>You have not contacted support yet.</Text>:reports.map(report=><View key={report.id} style={s.report}>
   <View style={s.reportTop}><Text style={s.reportCategory}>{report.category.replace(/_/g," ").toUpperCase()}</Text><Text style={s.reportStatus}>{report.status.replace(/_/g," ").toUpperCase()}</Text></View>
   <Text style={s.date}>{new Date(report.created_at).toLocaleString()}</Text><Text style={s.message}>{report.details}</Text>
   {report.admin_notes?<View style={s.reply}><Text style={s.replyTitle}>LOTty GO SUPPORT REPLIED</Text><Text style={s.replyText}>{report.admin_notes}</Text></View>:<Text style={s.waiting}>Waiting for a response from Lotty Go.</Text>}
  </View>)}
 </ScrollView>;
}
const s=StyleSheet.create({title:{fontSize:28,fontWeight:"900",color:colors.onSurface},sub:{fontSize:13,color:colors.muted,lineHeight:19},label:{fontSize:11,fontWeight:"900",color:colors.onSurfaceSecondary,marginTop:spacing.md},option:{padding:spacing.md,borderWidth:1,borderColor:"#39301B",borderRadius:radius.lg},selected:{borderColor:colors.brandPrimary,backgroundColor:colors.brandTertiary},textarea:{minHeight:120,textAlignVertical:"top",borderWidth:1,borderColor:"#39301B",borderRadius:radius.lg,padding:spacing.md,color:colors.onSurface},button:{minHeight:52,borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center",marginTop:spacing.sm},buttonText:{color:"#fff",fontWeight:"900"},sectionHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginTop:spacing.xl},sectionTitle:{fontSize:11,fontWeight:"900",letterSpacing:1,color:colors.muted},refresh:{fontSize:12,fontWeight:"800",color:colors.brandPrimary},report:{padding:spacing.md,borderRadius:radius.lg,backgroundColor:"#151517",borderWidth:1,borderColor:"#39301B",gap:spacing.sm},reportTop:{flexDirection:"row",justifyContent:"space-between",gap:spacing.sm},reportCategory:{fontSize:11,fontWeight:"900",color:colors.onSurface,flex:1},reportStatus:{fontSize:10,fontWeight:"900",color:colors.brandPrimary},date:{fontSize:10,color:colors.muted},message:{fontSize:13,lineHeight:19,color:colors.onSurface},reply:{padding:spacing.md,borderRadius:radius.md,backgroundColor:"#1D180E",borderWidth:1,borderColor:"#55451E",gap:spacing.xs},replyTitle:{fontSize:10,fontWeight:"900",color:colors.brandPrimary},replyText:{fontSize:13,lineHeight:19,color:colors.onSurface},waiting:{fontSize:11,color:colors.muted,fontStyle:"italic"}});
