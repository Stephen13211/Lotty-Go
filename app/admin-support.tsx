import { useState } from "react";
import { useQuery,useQueryClient } from "@tanstack/react-query";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Alert } from "@/src/lib/alert";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/lib/auth";
import { supabase } from "@/src/lib/supabase";
import { colors, radius, spacing } from "@/src/theme";

export default function AdminSupport(){
 const insets=useSafeAreaInsets();const {session}=useAuth();const qc=useQueryClient();const admin=session?.user.app_metadata?.role==="admin";
 const [drafts,setDrafts]=useState<Record<string,string>>({});const [savingId,setSavingId]=useState<string|null>(null);
 const {data=[],isLoading,error}=useQuery({queryKey:["admin-support-reports"],enabled:admin,queryFn:async()=>{const {data,error}=await supabase.from("ride_support_reports").select("*").order("created_at",{ascending:false}).limit(100);if(error)throw error;return data;}});
 const update=async(id:string,status:string)=>{try{const {error}=await supabase.from("ride_support_reports").update({status,updated_at:new Date().toISOString(),resolved_at:status==="resolved"?new Date().toISOString():null}).eq("id",id);if(error)throw error;await qc.invalidateQueries({queryKey:["admin-support-reports"]});}catch(e:any){Alert.alert("Update failed",e?.message??"Please try again.");}};
 const reply=async(id:string,current:string|null)=>{const message=(drafts[id]??current??"").trim();if(message.length<2){Alert.alert("Write a reply","Enter a response before sending it to the user.");return;}setSavingId(id);try{const {error}=await supabase.from("ride_support_reports").update({admin_notes:message,updated_at:new Date().toISOString()}).eq("id",id);if(error)throw error;setDrafts(v=>({...v,[id]:message}));await qc.invalidateQueries({queryKey:["admin-support-reports"]});Alert.alert("Reply saved","The user can now see your response in Help and support.");}catch(e:any){Alert.alert("Could not send reply",e?.message??"Please try again.");}finally{setSavingId(null);}};
 if(!admin)return <View style={s.center}><Text style={s.title}>Admin access required</Text></View>;
 return <ScrollView style={{flex:1,backgroundColor:colors.surface}} contentContainerStyle={{padding:spacing.xl,paddingTop:insets.top+spacing.lg,gap:spacing.md}}>
  <Text style={s.title}>Support and safety reports</Text><Text style={s.sub}>Reply to riders and drivers here. Your response appears in their Help and support screen.</Text>
  {isLoading?<ActivityIndicator color={colors.brandPrimary}/>:error?<Text style={s.sub}>Could not load reports: {(error as Error).message}</Text>:data.length===0?<Text style={s.sub}>No reports have been submitted.</Text>:data.map((r:any)=><View key={r.id} style={s.card}>
   <View style={{flexDirection:"row",justifyContent:"space-between"}}><Text style={s.category}>{r.category.replace(/_/g," ").toUpperCase()}</Text><Text style={[s.status,r.priority==="urgent"&&{color:colors.error}]}>{r.priority.toUpperCase()}</Text></View>
   <Text style={s.sub}>Status: {r.status} · {new Date(r.created_at).toLocaleString()}</Text><Text style={s.details}>{r.details}</Text><Text style={s.sub}>Report ID: {r.id}</Text>
   <Text style={s.label}>YOUR REPLY TO THE USER</Text><TextInput value={drafts[r.id]??r.admin_notes??""} onChangeText={value=>setDrafts(v=>({...v,[r.id]:value}))} multiline maxLength={3000} placeholder="Write a helpful response…" placeholderTextColor={colors.muted} style={s.replyInput}/>
   <Pressable disabled={savingId===r.id} onPress={()=>reply(r.id,r.admin_notes)} style={[s.replyButton,savingId===r.id&&{opacity:0.6}]}><Text style={s.replyButtonText}>{savingId===r.id?"Sending…":r.admin_notes?"Update and send reply":"Send reply"}</Text></Pressable>
   <View style={{flexDirection:"row",gap:spacing.sm,flexWrap:"wrap"}}>{["in_review","resolved","closed"].map(st=><Pressable key={st} onPress={()=>update(r.id,st)} style={s.action}><Text style={s.actionText}>{st.replace("_"," ")}</Text></Pressable>)}</View>
  </View>)}
 </ScrollView>;
}
const s=StyleSheet.create({center:{flex:1,alignItems:"center",justifyContent:"center"},title:{fontSize:27,fontWeight:"900",color:colors.onSurface},sub:{fontSize:12,color:colors.muted,lineHeight:18},card:{padding:spacing.md,borderRadius:radius.lg,backgroundColor:"#151517",gap:spacing.sm},category:{fontWeight:"900",color:colors.onSurface},status:{fontSize:10,fontWeight:"900",color:colors.brandPrimary},details:{color:colors.onSurface,lineHeight:20},label:{fontSize:10,fontWeight:"900",letterSpacing:1,color:colors.muted,marginTop:spacing.xs},replyInput:{minHeight:90,textAlignVertical:"top",borderWidth:1,borderColor:"#55451E",borderRadius:radius.md,padding:spacing.md,color:colors.onSurface},replyButton:{minHeight:42,borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},replyButtonText:{color:"#fff",fontSize:12,fontWeight:"900"},action:{paddingHorizontal:spacing.md,paddingVertical:spacing.sm,borderRadius:radius.pill,borderWidth:1,borderColor:colors.brandPrimary},actionText:{color:colors.brandPrimary,fontWeight:"800",fontSize:11}});
