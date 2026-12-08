import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...headers,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"").trim();
 if(!token)return reply({error:"Sign in required."},401);
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",secret=Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")??Deno.env.get("PAYSTACK_SECRET_KEY")??"";
 if(!url||!anon||!service||!secret.startsWith("sk_live_"))return reply({error:"Payment service is not configured."},503);
 const auth=createClient(url,anon,{auth:{persistSession:false}}),{data:ad,error:ae}=await auth.auth.getUser(token);
 if(ae||!ad.user)return reply({error:"Session expired."},401);
 let body:any;try{body=await req.json();}catch{return reply({error:"Invalid request."},400);}
 if(!body.ride_id)return reply({error:"Ride ID required."},400);
 const admin=createClient(url,service,{auth:{persistSession:false}});
 try{
  const {data:ride,error:re}=await admin.from("rides").select("id,rider_id,driver_id,status,payment_method,cancelled_by,cancellation_fee_amount,refund_amount").eq("id",body.ride_id).maybeSingle();
  if(re)throw re;if(!ride||![ride.rider_id,ride.driver_id].includes(ad.user.id))return reply({error:"Ride not found."},404);
  if(ride.status!=="cancelled"||ride.payment_method!=="card")return reply({error:"This is not a cancelled card ride."},409);
  const {data:payment,error:pe}=await admin.from("payments").select("id,gateway,gateway_reference,gateway_transaction_id,preauthorization_status,collection_status,refund_status,refund_reference").eq("ride_id",ride.id).maybeSingle();
  if(pe)throw pe;if(!payment||payment.gateway!=="paystack"||!payment.gateway_reference)return reply({error:"No Paystack payment or reservation was found."},409);

  // Captured card money: submit the refund now. Do not leave a refund obligation waiting for a manual action.
  if(payment.preauthorization_status==="captured"||payment.collection_status==="paid"){
   const amount=Number(ride.refund_amount??0);
   if(amount<=0)return reply({already_processed:true,message:"No card refund is due."});
   if(["processing","needs_attention","processed"].includes(payment.refund_status??""))return reply({already_processed:true,refund_status:payment.refund_status});
   let refundReference=payment.refund_reference as string|null;
   if(payment.refund_status==="pending"){
    if(!refundReference?.startsWith("lgcancel_"))return reply({already_processed:true,refund_status:"pending",message:"A refund request is already pending confirmation."});
    const lookup=await fetch("https://api.paystack.co/refund?reference="+encodeURIComponent(refundReference),{headers:{Authorization:"Bearer "+secret}});
    const found=await lookup.json().catch(()=>({}));
    if(!lookup.ok||found.status!==true)return reply({error:"Could not confirm the existing refund with Paystack. No duplicate refund was submitted.",retry_required:true},502);
    if(Array.isArray(found.data)&&found.data.length){
     const state=String(found.data[0]?.status??"pending").toLowerCase();
     const mapped=state==="processed"?"processed":state==="processing"?"processing":state==="needs-attention"?"needs_attention":state==="failed"?"failed":"pending";
     await admin.from("payments").update({refund_status:mapped,refund_reference:found.data[0]?.reference??refundReference}).eq("id",payment.id);
     await admin.from("rides").update({refund_status:mapped==="processed"?"refunded":mapped==="failed"?"failed":mapped==="pending"?"pending":"processing"}).eq("id",ride.id);
     return reply({already_processed:true,refund_status:mapped,amount});
    }
   }else{
    refundReference="lgcancel_"+crypto.randomUUID().replaceAll("-","");
    const {data:claim,error:claimError}=await admin.from("payments").update({refund_amount:amount,refund_status:"pending",refund_reference:refundReference,refund_reason:ride.cancelled_by===ride.driver_id?"Driver cancelled ride":"Rider cancellation refund",refund_initiated_at:new Date().toISOString()}).eq("id",payment.id).in("refund_status",["not_applicable","failed"]).select("id").maybeSingle();
    if(claimError)throw claimError;if(!claim)return reply({already_processed:true});
   }
   let transaction=payment.gateway_transaction_id;
   if(!transaction){
    const vr=await fetch("https://api.paystack.co/preauthorization/verify/"+encodeURIComponent(payment.gateway_reference),{headers:{Authorization:"Bearer "+secret}});
    const vd=await vr.json().catch(()=>({}));
    if(!vr.ok||vd.status!==true||vd.data?.status!=="captured"||!vd.data?.transaction_id)return reply({error:"Paystack capture is not yet confirmed. The refund will be retried after capture confirmation.",retry_required:true},409);
    transaction=String(vd.data.transaction_id);
    await admin.from("payments").update({gateway_transaction_id:transaction}).eq("id",payment.id);
   }
   const rr=await fetch("https://api.paystack.co/refund",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({transaction,amount:Math.round(amount*100),currency:"ZAR",reference:refundReference,customer_note:"Lotty Go cancelled ride refund",merchant_note:"Ride "+ride.id})});
   const rd=await rr.json().catch(()=>({}));
   if(!rr.ok||rd.status!==true){await admin.from("payments").update({refund_status:"failed"}).eq("id",payment.id);return reply({error:rd.message??"Paystack did not accept the refund. Please retry."},502);}
   const ps=String(rd.data?.status??"pending").toLowerCase();
   const mapped=ps==="processed"?"processed":ps==="processing"?"processing":ps==="needs-attention"?"needs_attention":"pending";
   await admin.from("payments").update({refund_status:mapped,refund_reference:rd.data?.reference??rd.data?.refund_reference??refundReference}).eq("id",payment.id);
   await admin.from("rides").update({refund_status:mapped==="processed"?"refunded":mapped==="pending"?"pending":"processing"}).eq("id",ride.id);
   return reply({submitted:true,refund_status:mapped,amount,currency:"ZAR",message:"Refund submitted to Paystack immediately. Your bank controls when the credit appears."});
  }

  if(payment.preauthorization_status==="released")return reply({already_processed:true});
  if(payment.preauthorization_status!=="reserved")return reply({message:"No active reservation can be settled automatically.",status:payment.preauthorization_status},409);
  const fee=Number(ride.cancellation_fee_amount??0),capture=ride.cancelled_by===ride.rider_id&&fee>0;
  const {data:claim,error:claimError}=await admin.from("payments").update({preauthorization_status:capture?"capturing":"releasing",...(capture?{total_fare:fee,driver_share:Math.round(fee*82)/100,lotty_share:Math.round((fee-Math.round(fee*82)/100)*100)/100}:{})}).eq("id",payment.id).eq("preauthorization_status","reserved").select("id").maybeSingle();
  if(claimError)throw claimError;if(!claim)return reply({already_processed:true});
  const endpoint=capture?"/preauthorization/capture":"/preauthorization/release";
  const payload=capture?{reference:payment.gateway_reference,currency:"ZAR",amount:String(Math.round(fee*100))}:{reference:payment.gateway_reference};
  const response=await fetch("https://api.paystack.co"+endpoint,{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.status!==true){await admin.from("payments").update({preauthorization_status:capture?"capture_failed":"release_failed"}).eq("id",payment.id);return reply({error:result.message??"Paystack could not settle the cancelled ride reservation."},502);}
  return reply({submitted:true,action:capture?"cancellation_fee_capture":"release",amount:capture?fee:0,message:capture?"Cancellation fee submitted for capture.":"Unused card hold release requested; Paystack indicates availability is generally within minutes."});
 }catch(e){return reply({error:e instanceof Error?e.message:"Could not settle cancelled ride payment."},500);}
});