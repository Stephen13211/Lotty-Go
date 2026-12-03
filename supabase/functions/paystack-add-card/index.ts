import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"").trim(),url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",secret=Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")??Deno.env.get("PAYSTACK_SECRET_KEY")??"";
 if(!token||!url||!anon||!service)return reply({error:"Sign in required."},401);if(!secret.startsWith("sk_live_"))return reply({error:"Live Paystack is not configured."},503);
 const auth=createClient(url,anon,{auth:{persistSession:false}}),{data:ad,error:ae}=await auth.auth.getUser(token);if(ae||!ad.user)return reply({error:"Session expired."},401);
 if(!ad.user.email)return reply({error:"Add an email address to your account before saving a card."},400);
 const admin=createClient(url,service,{auth:{persistSession:false}}),reference="lottygo-card-"+ad.user.id.replaceAll("-","").slice(0,12)+"-"+crypto.randomUUID().replaceAll("-","");
 try{
  const {error:insertError}=await admin.from("rider_card_setup_sessions").insert({reference,rider_id:ad.user.id,amount:1,status:"initializing"});if(insertError)throw insertError;
  const response=await fetch("https://api.paystack.co/preauthorization/initialize",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({email:ad.user.email,amount:"100",currency:"ZAR",reference,expire_action:"release",expire_after_days:1,callback_url:"https://oqcmwtfjgphumnhnjrpz.supabase.co/functions/v1/paystack-callback",metadata:{purpose:"lottygo_save_card",rider_id:ad.user.id}})});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.status!==true||!payload.data?.authorization_url){await admin.from("rider_card_setup_sessions").update({status:"failed",updated_at:new Date().toISOString()}).eq("reference",reference);return reply({error:payload.message??"Paystack could not start card verification."},400);}
  await admin.from("rider_card_setup_sessions").update({status:"checkout_started",updated_at:new Date().toISOString()}).eq("reference",reference);
  return reply({authorization_url:payload.data.authorization_url,reference,verification_amount:"R1.00",message:"Paystack will place a temporary R1 verification hold. Lotty Go releases it after the card is verified."});
 }catch(e){return reply({error:e instanceof Error?e.message:"Could not start card verification."},400);}
});