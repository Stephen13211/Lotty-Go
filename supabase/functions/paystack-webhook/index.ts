import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function hmac(secret:string,body:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["sign"]);return hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(body))));}
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let out=0;for(let i=0;i<a.length;i++)out|=a.charCodeAt(i)^b.charCodeAt(i);return out===0;}
const reply=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const secret=Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")??Deno.env.get("PAYSTACK_SECRET_KEY")??"",url=Deno.env.get("SUPABASE_URL")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
 if(!secret.startsWith("sk_live_")||!url||!service)return reply({error:"Webhook is not configured."},503);
 const raw=await req.text(),legacy=req.headers.get("x-paystack-signature")??"",modern=req.headers.get("paystack-signature")??"";
 let valid=false;const webhookSecret=Deno.env.get("PAYSTACK_LIVE_WEBHOOK_SECRET")??Deno.env.get("PAYSTACK_WEBHOOK_SECRET")??"";
 if(modern&&webhookSecret){let timestamp="";const signatures:string[]=[];for(const part of modern.split(",")){const i=part.indexOf("=");if(i<0)continue;const k=part.slice(0,i).trim(),v=part.slice(i+1).trim();if(k==="t")timestamp=v;if(k==="v1"){const c=v.indexOf(":");if(c>=0)signatures.push(v.slice(c+1));}}const seconds=Number(timestamp);if(/^\d+$/.test(timestamp)&&Math.abs(Date.now()/1000-seconds)<=300){const expected=await hmac(webhookSecret,timestamp+"."+raw);valid=signatures.some(s=>safeEqual(s.toLowerCase(),expected));}}
 if(!valid&&legacy)valid=safeEqual(legacy.toLowerCase(),await hmac(secret,raw));
 if(!valid)return reply({error:"Invalid webhook signature."},401);
 let event:any;try{event=JSON.parse(raw);}catch{return reply({error:"Invalid JSON."},400);}
 const eventName=String(event.event??"");const reference=String(event.data?.reference??event.data?.transaction_reference??event.data?.transaction?.reference??"");
 if(!reference)return reply({received:true,ignored:"missing_reference"});
 const admin=createClient(url,service,{auth:{persistSession:false}});
 try{
  if(eventName.startsWith("transfer.")){
   const {data:payout,error:payoutError}=await admin.from("payments").select("id,driver_payout_status").eq("payout_provider_reference",reference).maybeSingle();
   if(payoutError)throw payoutError;
   if(!payout)return reply({received:true,ignored:"unknown_transfer_reference"});
   const transferStatus=eventName==="transfer.success"?"paid":(["transfer.failed","transfer.reversed","transfer.abandoned","transfer.blocked","transfer.rejected"].includes(eventName))?"failed":null;
   if(!transferStatus)return reply({received:true,ignored:eventName});
   await admin.from("payments").update({driver_payout_status:transferStatus}).eq("id",payout.id);
   return reply({received:true,processed:"driver_transfer_"+transferStatus});
  }
  const {data:payment,error:pe}=await admin.from("payments").select("id,ride_id,rider_id,driver_id,total_fare,driver_share,preauthorization_amount,preauthorization_status,collection_status,payment_method,gateway_reference,refund_reference,payout_provider_reference,driver_payout_status").eq("gateway","paystack").eq("gateway_reference",reference).maybeSingle();
  if(pe)throw pe;
  if(payment && eventName.startsWith("refund.")){
   const rawStatus=String(event.data?.status??eventName.slice(7)).toLowerCase();
   const status=rawStatus==="processed"?"processed":rawStatus==="processing"?"processing":rawStatus==="needs-attention"?"needs_attention":rawStatus==="failed"?"failed":"pending";
   await admin.from("payments").update({refund_status:status,refund_reference:event.data?.refund_reference??payment.refund_reference??null}).eq("id",payment.id);
   await admin.from("rides").update({refund_status:status==="processed"?"refunded":status==="failed"?"failed":status==="pending"?"pending":"processing"}).eq("id",payment.ride_id);
   return reply({received:true,processed:"refund_"+status});
  }
  if(!payment){
   const {data:setup,error:setupError}=await admin.from("rider_card_setup_sessions").select("reference,rider_id,amount,status").eq("reference",reference).maybeSingle();
   if(setupError)throw setupError;if(!setup)return reply({error:"Payment reference not found."},404);
   if(eventName==="preauthorization.reserve.success"){
    const verify=await fetch(`https://api.paystack.co/preauthorization/verify/${encodeURIComponent(reference)}`,{headers:{Authorization:`Bearer ${secret}`}});
    const verified=await verify.json().catch(()=>({})),d=verified.data,auth=d?.authorization??{};
    if(!verify.ok||verified.status!==true||d?.currency!=="ZAR"||Number(d?.amount)!==100)return reply({error:"Card verification could not be confirmed."},400);
    if(auth.reusable===true&&typeof auth.authorization_code==="string"&&typeof auth.signature==="string"){
     const {count,error:countError}=await admin.from("rider_saved_cards").select("id",{count:"exact",head:true}).eq("rider_id",setup.rider_id);
     if(countError)throw countError;
     const {data:existingCard,error:existingError}=await admin.from("rider_saved_cards").select("id,is_default").eq("rider_id",setup.rider_id).eq("card_signature",auth.signature).maybeSingle();
     if(existingError)throw existingError;
     const {error:saveError}=await admin.from("rider_saved_cards").upsert({rider_id:setup.rider_id,authorization_code:auth.authorization_code,card_signature:auth.signature,last4:String(auth.last4??"").slice(-4),exp_month:auth.exp_month?String(auth.exp_month):null,exp_year:auth.exp_year?String(auth.exp_year):null,brand:auth.brand??null,card_type:auth.card_type??null,bank:auth.bank??null,reusable:true,is_default:existingCard?.is_default===true||(count??0)===0,updated_at:new Date().toISOString()},{onConflict:"rider_id,card_signature"});
     if(saveError)throw saveError;
    }
    await admin.from("rider_card_setup_sessions").update({status:auth.reusable===true?"releasing":"not_reusable",updated_at:new Date().toISOString()}).eq("reference",reference);
    const release=await fetch("https://api.paystack.co/preauthorization/release",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({reference})});
    const releaseData=await release.json().catch(()=>({}));
    if(!release.ok||releaseData.status!==true){await admin.from("rider_card_setup_sessions").update({status:"release_failed",updated_at:new Date().toISOString()}).eq("reference",reference);return reply({error:"Card token saved if reusable, but the R1 verification hold release needs attention."},500);}
    return reply({received:true,processed:auth.reusable===true?"card_saved_and_hold_release_requested":"card_not_reusable_hold_release_requested"});
   }
   if(eventName==="preauthorization.release.success"){
    await admin.from("rider_card_setup_sessions").update({status:"released",updated_at:new Date().toISOString()}).eq("reference",reference);
    return reply({received:true,processed:"card_verification_hold_released"});
   }
   if(eventName==="preauthorization.release.failed"){
    await admin.from("rider_card_setup_sessions").update({status:"release_failed",updated_at:new Date().toISOString()}).eq("reference",reference);
    return reply({received:true,processed:"card_verification_release_failed"});
   }
   return reply({received:true,ignored:eventName||"unknown"});
  }
  if(eventName.startsWith("preauthorization.")){
   const verify=await fetch(`https://api.paystack.co/preauthorization/verify/${encodeURIComponent(reference)}`,{headers:{Authorization:`Bearer ${secret}`}});
   const verified=await verify.json().catch(()=>({}));const data=verified.data;
   if(!verify.ok||verified.status!==true||!data||data.currency!=="ZAR")return reply({error:"Preauthorisation verification failed."},400);
   if(eventName==="preauthorization.reserve.success"){
    const held=Number(data.amount);if(!Number.isFinite(held)||held!==Math.round(Number(payment.preauthorization_amount)*100))return reply({error:"Reserved amount does not match the stored estimate."},400);
    const {data:rideRow,error:rideRowError}=await admin.from("rides").select("id,status").eq("id",payment.ride_id).maybeSingle();
    if(rideRowError)throw rideRowError;
    if(!rideRow||!["requested","accepted"].includes(rideRow.status)){
      await admin.from("payments").update({preauthorization_status:"releasing"}).eq("id",payment.id);
      const releaseResponse=await fetch("https://api.paystack.co/preauthorization/release",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({reference})});
      const releasePayload=await releaseResponse.json().catch(()=>({}));
      if(!releaseResponse.ok||releasePayload.status!==true){
        await admin.from("payments").update({preauthorization_status:"release_failed"}).eq("id",payment.id);
        return reply({error:"Ride was cancelled before authorisation completed; automatic release needs retry."},500);
      }
      return reply({received:true,processed:"cancelled_ride_reservation_release_requested"});
    }
    const {data:updatedRide,error:rideUpdateError}=await admin.from("rides").update({payment_status:"reserved"}).eq("id",payment.ride_id).in("status",["requested","accepted"]).select("id").maybeSingle();
    if(rideUpdateError)throw rideUpdateError;
    if(!updatedRide){
      await admin.from("payments").update({preauthorization_status:"releasing"}).eq("id",payment.id);
      await fetch("https://api.paystack.co/preauthorization/release",{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({reference})});
      return reply({received:true,processed:"cancelled_ride_reservation_release_requested"});
    }
    return reply({received:true,processed:"reservation_confirmed"});
   }
   if(eventName==="preauthorization.reserve.failed"){
    await admin.from("payments").update({preauthorization_status:"capture_failed",collection_status:"failed"}).eq("id",payment.id);
    await admin.from("rides").update({payment_status:"payment_failed"}).eq("id",payment.ride_id).eq("status","requested");
    return reply({received:true,processed:"reservation_failed"});
   }
   if(eventName==="preauthorization.capture.success"){
    const amount=Number(data.captured_amount);if(!Number.isFinite(amount)||amount!==Math.round(Number(payment.total_fare)*100))return reply({error:"Captured amount does not match the final fare."},400);
    const auth=data.authorization??{};
    if(auth.reusable===true&&typeof auth.authorization_code==="string"&&typeof auth.signature==="string"&&payment.rider_id){
     const {count,error:countError}=await admin.from("rider_saved_cards").select("id",{count:"exact",head:true}).eq("rider_id",payment.rider_id);
     if(countError)throw countError;
     const {data:existingCard,error:existingError}=await admin.from("rider_saved_cards").select("id,is_default").eq("rider_id",payment.rider_id).eq("card_signature",auth.signature).maybeSingle();
     if(existingError)throw existingError;
     const {error:saveError}=await admin.from("rider_saved_cards").upsert({rider_id:payment.rider_id,authorization_code:auth.authorization_code,card_signature:auth.signature,last4:String(auth.last4??"").slice(-4),exp_month:auth.exp_month?String(auth.exp_month):null,exp_year:auth.exp_year?String(auth.exp_year):null,brand:auth.brand??null,card_type:auth.card_type??null,bank:auth.bank??null,reusable:true,is_default:existingCard?.is_default===true||(count??0)===0,updated_at:new Date().toISOString()},{onConflict:"rider_id,card_signature"});
     if(saveError)throw saveError;
    }
    await admin.from("payments").update({preauthorization_status:"captured",collection_status:"paid",captured_amount:amount/100,gateway_transaction_id:data.transaction_id?String(data.transaction_id):null,paid_at:new Date().toISOString(),driver_payout_status:payment.payout_provider_reference?payment.driver_payout_status:"pending",lotty_settlement_status:"paid"}).eq("id",payment.id);
    await admin.from("rides").update({payment_status:"paid"}).eq("id",payment.ride_id);

    if(payment.driver_id){
     const {data:driverProfile,error:driverError}=await admin.from("driver_profiles")
      .select("payout_status,payout_transfer_recipient_code").eq("user_id",payment.driver_id).maybeSingle();
     if(driverError)throw driverError;
     if(driverProfile?.payout_status==="verified"&&driverProfile.payout_transfer_recipient_code){
      const payoutReference=payment.payout_provider_reference||("lgdrv_"+payment.id.replaceAll("-",""));
      const {data:claim,error:claimError}=await admin.from("payments").update({
       payout_provider_reference:payoutReference,driver_payout_status:"processing"
      }).eq("id",payment.id).eq("driver_payout_status","pending").is("payout_provider_reference",null).select("id").maybeSingle();
      if(claimError)throw claimError;
      if(claim){
       const transfer=await fetch("https://api.paystack.co/transfer",{
        method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},
        body:JSON.stringify({
         source:"balance",amount:String(Math.round(Number(payment.driver_share)*100)),
         currency:"ZAR",reference:payoutReference,recipient:driverProfile.payout_transfer_recipient_code,
         reason:"Lotty Go driver earnings - 82% share"
        })
       });
       const transferPayload=await transfer.json().catch(()=>({}));
       if(!transfer.ok||transferPayload.status!==true){
        await admin.from("payments").update({driver_payout_status:"failed"}).eq("id",payment.id).eq("payout_provider_reference",payoutReference);
        return reply({received:true,processed:"capture_confirmed",driver_payout:"failed",message:transferPayload.message??"Paystack transfer could not be initiated."});
       }
       if(transferPayload.data?.status==="success"){
        await admin.from("payments").update({driver_payout_status:"paid"}).eq("id",payment.id).eq("payout_provider_reference",payoutReference);
       }
      }
     }
    }
    return reply({received:true,processed:"capture_confirmed",driver_payout:"processing_or_waiting"});
   }
   if(eventName==="preauthorization.release.success"){
    await admin.from("payments").update({preauthorization_status:"released"}).eq("id",payment.id);
    await admin.from("rides").update({payment_status:"released"}).eq("id",payment.ride_id).eq("status","cancelled");
    return reply({received:true,processed:"reservation_released"});
   }
   if(eventName==="preauthorization.capture.failed"){
    await admin.from("payments").update({preauthorization_status:"capture_failed",collection_status:"failed"}).eq("id",payment.id);
    await admin.from("rides").update({payment_status:"payment_failed"}).eq("id",payment.ride_id);
    return reply({received:true,processed:"capture_failed"});
   }
   if(eventName==="preauthorization.release.failed"){
    await admin.from("payments").update({preauthorization_status:"release_failed"}).eq("id",payment.id);
    return reply({received:true,processed:"release_failed"});
   }
   return reply({received:true,ignored:eventName});
  }
  return reply({received:true,ignored:eventName||"unknown"});
 }catch(e){return reply({error:e instanceof Error?e.message:"Webhook processing failed."},500);}
});