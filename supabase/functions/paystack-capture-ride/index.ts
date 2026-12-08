import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"").trim();
 if(!token)return reply({error:"Sign in required."},401);
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",secret=Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")??Deno.env.get("PAYSTACK_SECRET_KEY")??"";
 if(!url||!anon||!service||!secret.startsWith("sk_live_"))return reply({error:"Payment service is not configured."},503);
 const auth=createClient(url,anon,{auth:{persistSession:false}}),{data:ad,error:ae}=await auth.auth.getUser(token);
 if(ae||!ad.user)return reply({error:"Session expired. Sign in again."},401);
 let body:any;try{body=await req.json();}catch{return reply({error:"Invalid request."},400);}
 if(!body.ride_id)return reply({error:"Ride ID is required."},400);
 const admin=createClient(url,service,{auth:{persistSession:false}});
 try{
  const {data:ride,error:re}=await admin.from("rides").select("id,rider_id,driver_id,fare,status,payment_method,payment_status").eq("id",body.ride_id).maybeSingle();
  if(re)throw re;if(!ride||![ride.rider_id,ride.driver_id].includes(ad.user.id))return reply({error:"Ride not found."},404);
  if(ride.payment_method!=="card"||ride.status!=="completed")return reply({error:"Only completed card rides can be captured."},409);
  if(ride.payment_status==="paid")return reply({already_paid:true});
  const {data:driverProfile,error:driverProfileError}=await admin.from("driver_profiles")
   .select("payout_status,payout_recipient_id,payout_transfer_recipient_code")
   .eq("user_id",ride.driver_id).maybeSingle();
  if(driverProfileError)throw driverProfileError;
  if(!driverProfile||driverProfile.payout_status!=="verified"||!driverProfile.payout_recipient_id||!driverProfile.payout_transfer_recipient_code)
   return reply({error:"The assigned driver's Paystack payout account is not verified. The card payment will not be captured until payout details are confirmed."},409);
  const {data:payment,error:pe}=await admin.from("payments").select("id,gateway_reference,preauthorization_status,preauthorization_amount,total_fare").eq("ride_id",ride.id).maybeSingle();
  if(pe)throw pe;if(!payment||payment.preauthorization_status!=="reserved"||!payment.gateway_reference)return reply({error:"There is no confirmed card reservation to capture."},409);
  const finalFare=Number(ride.fare),reserved=Number(payment.preauthorization_amount);
  if(!Number.isFinite(finalFare)||finalFare<=0)return reply({error:"Invalid final fare."},400);
  if(finalFare>reserved+0.001)return reply({error:"The final fare is higher than the authorised amount. The rider must approve an additional amount; Lotty Go will not capture more than the reserved amount."},409);
  const driverShare=Math.round(finalFare*82)/100,lottyShare=Math.round((finalFare-driverShare)*100)/100;
  const {error:up}=await admin.from("payments").update({driver_id:ride.driver_id,total_fare:finalFare,driver_share:driverShare,lotty_share:lottyShare,preauthorization_status:"capturing"}).eq("id",payment.id).eq("preauthorization_status","reserved");
  if(up)throw up;
  const response=await fetch("https://api.paystack.co/preauthorization/capture",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({reference:payment.gateway_reference,currency:"ZAR",amount:String(Math.round(finalFare*100))})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.status!==true){await admin.from("payments").update({preauthorization_status:"capture_failed"}).eq("id",payment.id);return reply({error:result.message??"Paystack could not capture the card reservation."},400);}
  return reply({capture_submitted:true,message:"Capture submitted. Paystack will confirm the final payment by webhook.",amount:finalFare});
 }catch(e){return reply({error:e instanceof Error?e.message:"Could not capture card payment."},400);}
});