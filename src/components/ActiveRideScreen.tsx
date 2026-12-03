import Icon from "@react-native-vector-icons/material-design-icons";
import * as Location from "expo-location";
import { useEffect, useMemo, useState } from "react";
import { Linking } from "react-native";
import { useRouter } from "expo-router";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MapView, Marker, Polyline } from "@/src/components/map";
import { useAuth } from "@/src/lib/auth";
import { supabase } from "@/src/lib/supabase";
import { acceptNextTripOffer, cancelRide, completeTrip, createTripShareLink, declineNextTripOffer, getMatchedDriverProfile, getMyNextTripOffer, getRiderPickupPin, getWaitingQuote, listRideMessages, markDriverArrived, revokeTripShareLinks, sendRideMessage, startTrip, updateDriverLocation, verifyPickupPin, type NextTripOffer, type WaitingQuote } from "@/src/lib/activeRide";
import type { Ride } from "@/src/lib/rides";
import { colors, radius, spacing } from "@/src/theme";

type Point={latitude:number;longitude:number};
export default function ActiveRideScreen({ride,role}:{ride:Ride;role:"rider"|"driver"}) {
 const {session}=useAuth(); const qc=useQueryClient(); const router=useRouter();
 const driver=role==="driver"; const [coords,setCoords]=useState<Point|null>(null);
 const [route,setRoute]=useState<Point[]>([]); const [routeDistanceKm,setRouteDistanceKm]=useState<number|null>(null); const [routeEtaMinutes,setRouteEtaMinutes]=useState<number|null>(null); const [message,setMessage]=useState(""); const [busy,setBusy]=useState(false); const [authorizing,setAuthorizing]=useState(false);
 const [quote,setQuote]=useState<WaitingQuote|null>(null); const [seconds,setSeconds]=useState(0); const [sharing,setSharing]=useState(false); const [shareActive,setShareActive]=useState(false); const [showCancelReasons,setShowCancelReasons]=useState(false); const [pinInput,setPinInput]=useState(""); const [pinVerified,setPinVerified]=useState(false);
 const {data:profile}=useQuery({queryKey:["matched-driver",ride.driver_id],queryFn:()=>getMatchedDriverProfile(ride.id),enabled:!driver&&!!ride.driver_id,refetchInterval:15000});
 const {data:messages=[]}=useQuery({queryKey:["ride-messages",ride.id],queryFn:()=>listRideMessages(ride.id),refetchInterval:4000});
 const [offerNow,setOfferNow]=useState(Date.now());
 const {data:nextTripOffer}=useQuery({queryKey:["driver-next-trip-offer",session?.user.id],queryFn:getMyNextTripOffer,enabled:driver&&!!session,refetchInterval:driver?1000:false});
 const nextOffer:NextTripOffer|null=nextTripOffer??null;
 const nextOfferSeconds=nextOffer?Math.max(0,Math.ceil((new Date(nextOffer.expires_at).getTime()-offerNow)/1000)):0;
 useEffect(()=>{const id=setInterval(()=>setOfferNow(Date.now()),250);return()=>clearInterval(id);},[]);
 const respondNextOffer=async(accept:boolean)=>{
  if(!nextOffer||nextOfferSeconds<=0)return;
  try{
   if(accept){await acceptNextTripOffer(nextOffer.ride_id);Alert.alert("Next trip accepted","This trip is queued and will start automatically when your current passenger's trip is complete.");}
   else{await declineNextTripOffer(nextOffer.ride_id);}
   qc.invalidateQueries({queryKey:["driver-next-trip-offer"]});
  }catch(e:any){qc.invalidateQueries({queryKey:["driver-next-trip-offer"]});Alert.alert(accept?"Offer unavailable":"Could not decline",e?.message??"This offer may have expired.");}
 };
 const {data:pickupPin}=useQuery({queryKey:["rider-pickup-pin",ride.id],queryFn:()=>getRiderPickupPin(ride.id),enabled:!driver&&ride.status==="accepted"});
 const destination:Point=ride.status==="accepted"?{latitude:ride.pickup_lat,longitude:ride.pickup_lng}:{latitude:ride.dropoff_lat,longitude:ride.dropoff_lng};
 const center=coords??(driver?{latitude:ride.pickup_lat,longitude:ride.pickup_lng}:ride.driver_latitude&&ride.driver_longitude?{latitude:ride.driver_latitude,longitude:ride.driver_longitude}:destination);
 useEffect(()=>{const channel=supabase.channel("ride-"+ride.id).on("postgres_changes",{event:"*",schema:"public",table:"rides",filter:"id=eq."+ride.id},()=>{qc.invalidateQueries({queryKey:["active-ride"]});qc.invalidateQueries({queryKey:["my-rides"]});}).on("postgres_changes",{event:"INSERT",schema:"public",table:"ride_messages",filter:"ride_id=eq."+ride.id},()=>qc.invalidateQueries({queryKey:["ride-messages",ride.id]})).subscribe();return()=>{supabase.removeChannel(channel);};},[ride.id,qc]);
 useEffect(()=>{if(!driver||ride.status==="completed"||ride.status==="cancelled")return;let alive=true;let subscription:Location.LocationSubscription|undefined;(async()=>{const p=await Location.requestForegroundPermissionsAsync();if(p.status!=="granted")return;try{const current=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});if(alive){const point={latitude:current.coords.latitude,longitude:current.coords.longitude};setCoords(point);updateDriverLocation(ride.id,point.latitude,point.longitude).catch(()=>{});}}catch{}if(!alive)return;subscription=await Location.watchPositionAsync({accuracy:Location.Accuracy.Balanced,timeInterval:5000,distanceInterval:10},loc=>{const point={latitude:loc.coords.latitude,longitude:loc.coords.longitude};setCoords(point);updateDriverLocation(ride.id,point.latitude,point.longitude).catch(()=>{});});})();return()=>{alive=false;subscription?.remove();};},[driver,ride.id,ride.status]);
 useEffect(()=>{if(!ride.driver_arrived_at||ride.status!=="accepted")return;const update=()=>setSeconds(Math.max(0,Math.floor((Date.now()-new Date(ride.driver_arrived_at!).getTime())/1000)));update();const id=setInterval(update,1000);return()=>clearInterval(id);},[ride.driver_arrived_at,ride.status]);
 useEffect(()=>{if(!ride.driver_arrived_at||ride.status!=="accepted")return;let alive=true;const load=async()=>{try{const q=await getWaitingQuote(ride.id);if(alive){setQuote(q);if(q?.charging_started){} }}catch{}};load();const id=setInterval(load,5000);return()=>{alive=false;clearInterval(id);};},[ride.id,ride.driver_arrived_at,ride.status]);
 useEffect(()=>{if(!driver&&ride.driver_latitude&&ride.driver_longitude)setCoords({latitude:ride.driver_latitude,longitude:ride.driver_longitude});},[driver,ride.driver_latitude,ride.driver_longitude]);
 useEffect(()=>{let alive=true;const from=coords??(driver?{latitude:ride.pickup_lat,longitude:ride.pickup_lng}:ride.driver_latitude&&ride.driver_longitude?{latitude:ride.driver_latitude,longitude:ride.driver_longitude}:destination);const url=`https://router.project-osrm.org/route/v1/driving/${from.longitude},${from.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson`;fetch(url).then(r=>r.json()).then(j=>{const best=j?.routes?.[0];const line=best?.geometry?.coordinates;if(alive&&Array.isArray(line)){setRoute(line.map(([longitude,latitude]:number[])=>({latitude,longitude})));setRouteDistanceKm(typeof best.distance==="number"?best.distance/1000:null);setRouteEtaMinutes(typeof best.duration==="number"?Math.max(1,Math.round(best.duration/60)):null);}}).catch(()=>{setRoute([from,destination]);setRouteDistanceKm(null);setRouteEtaMinutes(null);});return()=>{alive=false;};},[ride.id,ride.status,coords?.latitude,coords?.longitude]);
 const authorizeCard=async()=>{
  if(!session||driver||(ride.payment_method!=="card"&&ride.payment_method!=="eft"))return;
  setAuthorizing(true);
  try{
   const {data,error}=await supabase.functions.invoke("paystack-initiate-payment",{body:{ride_id:ride.id}});
   if(error)throw error;
   if(data?.reserved_without_checkout===true){
    Alert.alert("Saved card authorised",data.message??"Your saved card was used. Paystack is confirming the reservation.");
    qc.invalidateQueries({queryKey:["active-ride"]});
    return;
   }
   const checkoutUrl=data?.authorization_url??data?.checkout_url??data?.preauthorization_url;
   if(!checkoutUrl)throw new Error(data?.message??data?.error??"Paystack did not return a checkout link.");
   await Linking.openURL(checkoutUrl);
  }catch(e:any){Alert.alert("Card authorisation failed",e?.message??"Please try again.");}
  finally{setAuthorizing(false);}
 };
 const send=async()=>{if(!session||!message.trim())return;try{await sendRideMessage(ride.id,session.user.id,message);setMessage("");qc.invalidateQueries({queryKey:["ride-messages",ride.id]});}catch(e:any){Alert.alert("Message not sent",e.message??"Please try again.");}};
 const action=async(fn:()=>Promise<any>,label:string)=>{setBusy(true);try{await fn();qc.invalidateQueries({queryKey:["active-ride"]});qc.invalidateQueries({queryKey:["my-rides"]});}catch(e:any){Alert.alert(label,e?.message??"Please try again.");}finally{setBusy(false);}};
 const shareTrip=async()=>{setSharing(true);try{const link=await createTripShareLink(ride.id);setShareActive(true);await Share.share({title:"Share your Lotty Go trip",message:"I am sharing my Lotty Go trip with you. Follow the trip and driver location here: "+link});}catch(e:any){Alert.alert("Could not share trip",e?.message??"Please try again.");}finally{setSharing(false);}};
 const stopSharing=async()=>{setSharing(true);try{await revokeTripShareLinks(ride.id);setShareActive(false);Alert.alert("Trip sharing stopped","Previously shared links can no longer show this trip.");}catch(e:any){Alert.alert("Could not stop sharing",e?.message??"Please try again.");}finally{setSharing(false);}};
 const cancellationReasons=["Changed my mind","Booked by mistake","Driver taking too long","Pickup location is wrong","Destination or trip details changed","Found another ride","Safety concern","Other"];
 const driverDistanceKm=ride.driver_latitude!=null&&ride.driver_longitude!=null?(()=>{const rad=(n:number)=>n*Math.PI/180;const dLat=rad(ride.driver_latitude!-ride.pickup_lat),dLng=rad(ride.driver_longitude!-ride.pickup_lng);const a=Math.sin(dLat/2)**2+Math.cos(rad(ride.pickup_lat))*Math.cos(rad(ride.driver_latitude!))*Math.sin(dLng/2)**2;return 6371*2*Math.asin(Math.sqrt(a));})():null;
 const chooseCancel=(reason:string)=>{
  setShowCancelReasons(false);
  const locationFresh=!!ride.driver_location_updated_at&&Date.now()-new Date(ride.driver_location_updated_at).getTime()<120000;
  const likelyFee=!driver&&ride.status==="accepted"&&ride.payment_method==="card"&&locationFresh&&driverDistanceKm!=null&&driverDistanceKm<1;
  Alert.alert("Confirm cancellation",likelyFee?"Your driver is less than 1 km from pickup. A R10 cancellation fee will be recorded. Do you want to continue?":"Are you sure you want to cancel this trip?",[
   {text:"Keep trip",style:"cancel"},
   {text:"Cancel trip",style:"destructive",onPress:async()=>{try{const result=await cancelRide(ride.id,reason);qc.invalidateQueries({queryKey:["active-ride"]});qc.invalidateQueries({queryKey:["requested-ride"]});qc.invalidateQueries({queryKey:["driver-ride-offer"]});qc.invalidateQueries({queryKey:["my-rides"]});if(driver){Alert.alert("Trip cancelled",Number(result?.refund_amount??0)>0?"The driver cancelled. A full card refund has been recorded as pending; it still needs to be processed by the payment provider.":"The driver cancelled. No card payment has been collected for this booking, so there is no payment to refund.");}else if(Number(result?.cancellation_fee??0)>0){Alert.alert("Trip cancelled","A R10 card cancellation fee applies: R7.50 for the driver and R2.50 for Lotty Go. It is recorded but has not been collected yet.");}else{Alert.alert("Trip cancelled","Your trip has been cancelled. No cancellation fee applies.");}}catch(e:any){Alert.alert("Could not cancel",e?.message??"Please try again.");}}}
  ]);
 };

 const verifyPin=async()=>{setBusy(true);try{await verifyPickupPin(ride.id,pinInput.trim());setPinVerified(true);setPinInput("");Alert.alert("PIN verified","You can now start the trip.");}catch(e:any){Alert.alert("PIN not accepted",e?.message??"Check the code with the rider.");}finally{setBusy(false);}};
 const arrived=()=>action(()=>markDriverArrived(ride.id),"Could not mark arrival");
 const start=()=>action(async()=>{const result=await startTrip(ride.id);Alert.alert("Trip started",result?.final_waiting_fee>0?`Waiting fee added: R${Number(result.final_waiting_fee).toFixed(2)}`:"Your trip has started.");},"Could not start trip");
 const complete=()=>Alert.alert("Complete this trip?","Confirm that the passenger has reached the destination.",[{text:"Not yet",style:"cancel"},{text:"Complete trip",onPress:()=>action(()=>completeTrip(ride.id),"Could not complete trip")}]);
 const emergency=()=>Alert.alert("Emergency assistance","If anyone is in immediate danger, call South Africa's police emergency number 10111. Lotty Go will also record an urgent safety report for this active trip.",[{text:"Cancel",style:"cancel"},{text:"Call 10111",style:"destructive",onPress:async()=>{try{const {error}=await supabase.rpc("submit_ride_emergency_alert",{p_ride_id:ride.id,p_details:"Emergency assistance requested during an active Lotty Go trip"});if(error)throw error;}catch(e:any){Alert.alert("Report not saved",e?.message??"You can still call emergency services now.");}try{await Linking.openURL("tel:10111");}catch{Alert.alert("Call unavailable","Please dial 10111 manually from your phone.");}}}]);
 const reportIssue=()=>router.push({pathname:"/report-issue",params:{rideId:ride.id}});
 const fmt=(n:number)=>`${Math.floor(n/60).toString().padStart(2,"0")}:${(n%60).toString().padStart(2,"0")}`;
 const mapCenter=coords??destination;
 const driverName=profile?.legal_name||"Your driver";
 const statusText=ride.status==="accepted"?(ride.driver_arrived_at?"Driver has arrived":"Driver is on the way"): "You're on your way";
 return <View style={s.root}>
  <MapView style={StyleSheet.absoluteFill} region={{...mapCenter,latitudeDelta:0.035,longitudeDelta:0.035}} showsUserLocation={driver}>
   <Marker coordinate={destination} pinColor={ride.status==="accepted"?"#E5A000":colors.brandPrimary}/>
   {coords&&<Marker coordinate={coords}/>}
   {route.length>1&&<Polyline coordinates={route} strokeColor={colors.brandPrimary} strokeWidth={5}/>}
  </MapView>
  {driver&&nextOffer&&nextOfferSeconds>0?<View style={s.nextOffer}>
   <View style={s.nextOfferTop}><Text style={s.nextOfferTitle}>NEXT TRIP · {nextOfferSeconds}s</Text><Text style={s.nextOfferFare}>R{Number(nextOffer.fare).toFixed(2)}</Text></View>
   <Text style={s.nextOfferAddress} numberOfLines={1}>Pickup · {nextOffer.pickup_address}</Text>
   <Text style={s.nextOfferAddress} numberOfLines={1}>Drop-off · {nextOffer.dropoff_address}</Text>
   <Text style={s.nextOfferMeta}>{Number(nextOffer.distance_km).toFixed(1)} km · {String(nextOffer.ride_type).replace(/_/g," ")}</Text>
   <View style={s.nextOfferActions}>
    <Pressable onPress={()=>respondNextOffer(false)} style={s.nextDecline}><Text style={s.nextDeclineText}>Decline</Text></Pressable>
    <Pressable onPress={()=>respondNextOffer(true)} style={s.nextAccept}><Text style={s.nextAcceptText}>Accept</Text></Pressable>
   </View>
  </View>:null}
  <ScrollView style={s.sheet} contentContainerStyle={{padding:spacing.lg,gap:spacing.md}}>
   <Text style={s.title}>{driver?(ride.status==="accepted"?(ride.driver_arrived_at?"You’ve arrived at pickup":"Head to pickup"):"Trip in progress"):statusText}</Text>
   <Text style={s.muted}>{ride.status==="accepted"?"Pickup: "+ride.pickup_address:"Destination: "+ride.dropoff_address}</Text>
   {routeEtaMinutes!=null?<Text style={s.routeEta}>{driver?(ride.status==="accepted"?"To pickup":"To destination"):"Driver route estimate"} · {routeEtaMinutes} min · {routeDistanceKm?.toFixed(1)??"—"} km</Text>:null}
   {driver&&ride.status==="accepted"&&!ride.driver_arrived_at?<Pressable disabled={busy} onPress={arrived} style={s.arrivedButton}>{busy?<ActivityIndicator color="#fff"/>:<Text style={s.primaryText}>I’ve arrived at pickup</Text>}</Pressable>:null}
   {!driver&&ride.status==="accepted"&&pickupPin?.pin_value?<View style={s.pinCard}><Text style={s.pinLabel}>YOUR PICKUP PIN</Text><Text style={s.pinValue}>{pickupPin.pin_value}</Text><Text style={s.muted}>Show this code to your driver when they arrive. Do not share it before pickup.</Text></View>:null}
   {!driver&&ride.driver_id?<View style={s.profile}>
    {profile?.profile_photo_url?<Image source={{uri:profile.profile_photo_url}} style={s.photo}/>:<View style={s.photoFallback}><Icon name="account" size={30} color={colors.onBrandPrimary}/></View>}
    <View style={{flex:1,gap:3}}><Text style={s.name}>{driverName}</Text><Text style={s.muted}>{[profile?.vehicle_make,profile?.vehicle_model,profile?.vehicle_year].filter(Boolean).join(" ")||"Vehicle details pending"}</Text><Text style={s.plate}>{profile?.vehicle_registration||"Registration pending"}</Text></View>
   </View>:null}
   <View style={s.info}><Text style={s.infoLabel}>FARE</Text><Text style={s.fare}>R{Number(ride.fare).toFixed(2)}</Text><Text style={s.muted}>{ride.status.replace("_"," ").toUpperCase()}</Text></View>
   {!driver&&(ride.payment_method==="card"||ride.payment_method==="eft")&&ride.status==="accepted"?(()=>{
    const paymentStatus=String((ride as any).payment_status??"not_started");
    const heldAmount=Math.ceil(Number(ride.fare)*1.25*100)/100;
    const isEft=ride.payment_method==="eft";
    return paymentStatus==="reserved"||paymentStatus==="paid"
     ?<View style={s.notice}><Text style={s.noticeText}>{isEft?"Bank payment confirmed. Your driver can start the trip.":"Card authorisation confirmed. The final fare, including any waiting fee, will be collected when the trip is completed. Any unused part of the temporary hold will be released."}</Text></View>
     :<View style={s.notice}><Text style={s.noticeText}>{isEft?"Pay the ride fare securely by Instant EFT before the driver starts. Your bank will authorise the payment through Ozow.":"Before the trip starts, authorise a temporary card hold of R"+heldAmount.toFixed(2)+" (fare plus 25%). Only the final fare, including any waiting fee, is collected; the unused hold is released."}</Text><Pressable disabled={authorizing} onPress={authorizeCard} style={[s.primary,{marginTop:spacing.sm,opacity:authorizing?0.6:1}]}>{authorizing?<ActivityIndicator color="#fff"/>:<Text style={s.primaryText}>{isEft?"Pay by bank":"Authorise card payment"}</Text>}</Pressable></View>;
   })():null}
   <Pressable disabled={sharing} onPress={shareTrip} style={s.shareButton}>{sharing?<ActivityIndicator color={colors.onSurface}/>:<><Icon name="share-variant" size={20} color={colors.onSurface}/><Text style={s.shareText}>Share live trip</Text></>}</Pressable>
   {ride.status==="accepted"?<><Pressable onPress={()=>setShowCancelReasons(v=>!v)} style={s.cancelButton}><Text style={s.cancelButtonText}>Cancel trip</Text></Pressable>{showCancelReasons?<View style={s.cancelReasons}><Text style={s.section}>WHY ARE YOU CANCELLING?</Text>{cancellationReasons.map(reason=><Pressable key={reason} onPress={()=>chooseCancel(reason)} style={s.reasonOption}><Text style={s.reasonText}>{reason}</Text></Pressable>)}</View>:null}</>:null}

   {shareActive?<Pressable disabled={sharing} onPress={stopSharing} style={s.stopShareButton}><Text style={s.stopShareText}>Stop sharing this trip</Text></Pressable>:null}
   {driver&&ride.status==="accepted"&&ride.driver_arrived_at?<View style={s.wait}><Text style={s.waitTitle}>Passenger waiting time</Text><Text style={s.timer}>{fmt(seconds)}</Text>{!pinVerified?<><Text style={s.muted}>Ask the rider for their four-digit pickup PIN.</Text><TextInput value={pinInput} onChangeText={setPinInput} keyboardType="number-pad" maxLength={4} placeholder="Enter pickup PIN" placeholderTextColor={colors.muted} style={s.input}/><Pressable disabled={busy||pinInput.length!==4} onPress={verifyPin} style={s.primary}>{busy?<ActivityIndicator color="#fff"/>:<Text style={s.primaryText}>Verify pickup PIN</Text>}</Pressable></>:<Text style={s.pinVerified}>Pickup PIN verified</Text>}<Text style={s.muted}>{seconds<(quote?.free_minutes??2)*60?`${Math.ceil(((quote?.free_minutes??2)*60-seconds)/60)} free minute(s) remaining`:`Waiting fee active · R${Number(quote?.waiting_fee??0).toFixed(2)} so far`}</Text><Pressable disabled={busy||!pinVerified} onPress={start} style={[s.primary,!pinVerified&&{opacity:0.45}]}>{busy?<ActivityIndicator color="#fff"/>:<Text style={s.primaryText}>Start trip</Text>}</Pressable></View>:null}
   {driver&&ride.status==="in_progress"?<Pressable disabled={busy} onPress={complete} style={s.primary}>{busy?<ActivityIndicator color="#fff"/>:<Text style={s.primaryText}>Complete trip</Text>}</Pressable>:null}
   {!driver&&ride.status==="accepted"&&ride.driver_arrived_at?<View style={s.notice}><Text style={s.noticeText}>{quote?.charging_started?"Waiting charges have started.":`Your first ${quote?.free_minutes??2} minutes after arrival are free.`}</Text>{quote?.charging_started?<Text style={s.noticeText}>Current waiting fee: R{Number(quote.waiting_fee).toFixed(2)}</Text>:null}</View>:null}
   <Pressable onPress={emergency} style={[s.cancelButton,{borderWidth:1,borderColor:colors.error,borderRadius:radius.pill}]}><Text style={[s.cancelButtonText,{fontSize:14}]}>Emergency help · Call 10111</Text></Pressable>
   <Pressable onPress={reportIssue} style={s.shareButton}><Icon name="alert-circle-outline" size={19} color={colors.onSurface}/><Text style={s.shareText}>Report a problem</Text></Pressable>
   <Text style={s.section}>IN-APP CHAT</Text>
   <View style={s.chat}>{messages.map(m=><View key={m.id} style={[s.bubble,m.sender_id===session?.user.id?s.mine:s.theirs]}><Text style={s.bubbleText}>{m.body}</Text></View>)}</View>
   <View style={s.composer}><TextInput value={message} onChangeText={setMessage} placeholder="Write a message…" placeholderTextColor={colors.muted} style={s.input}/><Pressable onPress={send} style={s.send}><Icon name="send" size={20} color="#fff"/></Pressable></View>
   <Text style={s.muted}>Chat and live location are available only to the rider and assigned driver during this active trip.</Text>
  </ScrollView>
 </View>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:colors.surface},nextOffer:{position:"absolute",top:48,left:spacing.md,right:spacing.md,zIndex:20,elevation:20,padding:spacing.md,borderRadius:radius.lg,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.brandPrimary,gap:spacing.xs,shadowColor:"#000",shadowOpacity:0.18,shadowRadius:8,shadowOffset:{width:0,height:3}},nextOfferTop:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},nextOfferTitle:{fontSize:12,fontWeight:"900",letterSpacing:0.7,color:colors.brandPrimary},nextOfferFare:{fontSize:18,fontWeight:"900",color:colors.onSurface},nextOfferAddress:{fontSize:12,fontWeight:"700",color:colors.onSurface},nextOfferMeta:{fontSize:11,color:colors.muted,textTransform:"capitalize"},nextOfferActions:{flexDirection:"row",gap:spacing.sm,marginTop:spacing.xs},nextDecline:{flex:1,minHeight:40,borderRadius:radius.pill,alignItems:"center",justifyContent:"center",backgroundColor: "#151517"},nextDeclineText:{fontWeight:"800",color:colors.onSurface},nextAccept:{flex:1,minHeight:40,borderRadius:radius.pill,alignItems:"center",justifyContent:"center",backgroundColor:colors.brandSecondary},nextAcceptText:{fontWeight:"900",color:colors.onBrandSecondary},sheet:{position:"absolute",left:0,right:0,bottom:0,maxHeight:"57%",backgroundColor:colors.surface,borderTopLeftRadius:radius.lg,borderTopRightRadius:radius.lg,elevation:12},title:{fontSize:22,fontWeight:"900",color:colors.onSurface},muted:{fontSize:12,color:colors.muted,lineHeight:18},routeEta:{fontSize:13,fontWeight:"800",color:colors.brandPrimary},profile:{flexDirection:"row",alignItems:"center",gap:spacing.md,padding:spacing.md,backgroundColor: "#151517",borderRadius:radius.lg},photo:{width:62,height:62,borderRadius:31},photoFallback:{width:62,height:62,borderRadius:31,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},name:{fontSize:17,fontWeight:"900",color:colors.onSurface},plate:{fontSize:13,fontWeight:"900",color:colors.onSurface},pinCard:{padding:spacing.md,backgroundColor:colors.brandTertiary,borderRadius: radius.lg,alignItems:"center",gap:spacing.xs},pinLabel:{fontSize:10,fontWeight:"900",letterSpacing:1,color:colors.onBrandTertiary},pinValue:{fontSize:34,fontWeight:"900",letterSpacing:8,color:colors.onBrandTertiary},pinVerified:{fontSize:13,fontWeight:"900",color:colors.success},info:{flexDirection:"row",alignItems:"center",gap:spacing.md},infoLabel:{fontSize:10,fontWeight:"900",color:colors.muted},fare:{fontSize:20,fontWeight:"900",color:colors.brandPrimary},cancelButton:{minHeight:42,alignItems:"center",justifyContent:"center"},cancelButtonText:{color:colors.error,fontWeight:"800",fontSize:13},cancelReasons:{padding:spacing.md,backgroundColor: "#151517",borderRadius: radius.lg,gap:spacing.xs},reasonOption:{paddingVertical:spacing.sm,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},reasonText:{color:colors.onSurface,fontSize:14,fontWeight:"600"},shareButton:{minHeight:48,borderRadius:radius.pill,borderWidth:1,borderColor: "#39301B",backgroundColor: "#151517",flexDirection:"row",alignItems:"center",justifyContent:"center",gap:spacing.sm},shareText:{fontWeight:"800",fontSize:14,color:colors.onSurface},stopShareButton:{minHeight:40,alignItems:"center",justifyContent:"center"},stopShareText:{fontWeight:"800",fontSize:13,color:colors.error},primary:{minHeight:52,borderRadius:radius.pill,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"},arrivedButton:{minHeight:52,borderRadius:radius.pill,backgroundColor:colors.success,alignItems:"center",justifyContent:"center"},primaryText:{fontWeight:"900",fontSize:15,color:"#fff"},wait:{padding:spacing.md,borderRadius: radius.lg,backgroundColor: "#151517",gap:spacing.sm},waitTitle:{fontWeight:"900",color:colors.onSurface},timer:{fontSize:28,fontWeight:"900",color:colors.brandPrimary},notice:{padding:spacing.md,backgroundColor:colors.brandTertiary,borderRadius: radius.lg,gap:4},noticeText:{color:colors.onBrandTertiary,fontWeight:"700"},section:{fontSize:11,fontWeight:"900",letterSpacing:1,color:colors.muted},chat:{gap:spacing.sm},bubble:{maxWidth:"85%",padding:spacing.md,borderRadius: radius.lg},mine:{alignSelf:"flex-end",backgroundColor:colors.brandPrimary},theirs:{alignSelf:"flex-start",backgroundColor: "#151517"},bubbleText:{color:colors.onSurface},composer:{flexDirection:"row",gap:spacing.sm},input:{flex:1,minHeight:46,borderWidth:1,borderColor: "#39301B",borderRadius:radius.pill,paddingHorizontal:spacing.md,color:colors.onSurface},send:{width:46,height:46,borderRadius:23,backgroundColor:colors.brandPrimary,alignItems:"center",justifyContent:"center"}});
