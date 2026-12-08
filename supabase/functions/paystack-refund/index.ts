import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"").trim();
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",secret=Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")??Deno.env.get("PAYSTACK_SECRET_KEY")??"";
 if(!token)return reply({error:"Sign in required."},401);
 if(!url||!anon||!service||!secret.startsWith("sk_live_"))return reply({error:"Live refund service is not configured."},503);
 const auth=createClient(url,anon,{auth:{persistSession:false}});
 const {data:authData,error:authError}=await auth.auth.getUser(token);
 if(authError||!authData.user)return reply({error:"Session expired. Sign in again."},401);
 const isAdmin=authData.user.app_metadata?.role==="admin";
 let input:{ride_id?:string;amount?:number;reason?:string};
 try{input=await req.json();}catch{return reply({error:"Invalid request."},400);}
 if(!input.ride_id)return reply({error:"Ride ID is required."},400);
 const admin=createClient(url,service,{auth:{persistSession:false}});
 try{
  const {data:ride,error:rideError}=await admin.from("rides").select("id,status,payment_method,refund_amount,refund_status,rider_id").eq("id",input.ride_id).maybeSingle();
  if(rideError)throw rideError;if(!ride)return reply({error:"Ride not found."},404);
  if(ride.payment_method!=="card")return reply({error:"Only card payments can be refunded through Paystack."},409);
  if(!isAdmin&&(ride.rider_id!==authData.user.id||ride.status!=="cancelled"))return reply({error:"Only an administrator or the rider of a cancelled ride can request this refund."},403);
  const {data:payment,error:paymentError}=await admin.from("payments").select("id,gateway,gateway_reference,gateway_transaction_id,total_fare,collection_status,refund_status,refund_amount").eq("ride_id",ride.id).maybeSingle();
  if(paymentError)throw paymentError;
  if(!payment||payment.gateway!=="paystack"||(!payment.gateway_transaction_id&&!payment.gateway_reference)||payment.collection_status!=="paid")return reply({error:"No successfully collected Paystack payment exists for this ride."},409);
  if(["pending","processing","needs_attention","processed"].includes(payment.refund_status))return reply({error:"A refund has already been submitted or completed. Check its status before trying again.",refund_status:payment.refund_status},409);
  const amount=isAdmin?Number(input.amount??ride.refund_amount??payment.total_fare):Number(ride.refund_amount);
  if(!Number.isFinite(amount)||amount<=0||amount>Number(payment.total_fare)+0.001)return reply({error:"Refund amount must be greater than zero and no more than the original fare."},400);
  if(!isAdmin&&Math.abs(amount-Number(ride.refund_amount))>0.001)return reply({error:"The refund amount does not match the cancellation refund calculated by Lotty Go."},403);
  const cents=Math.round(amount*100);
  const {data:claimed,error:claimError}=await admin.from("payments").update({refund_amount:amount,refund_status:"pending",refund_reason:String(input.reason??"Lotty Go ride refund").slice(0,300),refund_initiated_at:new Date().toISOString()}).eq("id",payment.id).in("refund_status",["not_applicable","failed"]).select("id").maybeSingle();
  if(claimError)throw claimError;if(!claimed)return reply({error:"A refund request is already being handled. Refresh the refund status."},409);
  const verifyPath=payment.gateway_transaction_id?"/transaction/"+encodeURIComponent(payment.gateway_transaction_id):"/transaction/verify/"+encodeURIComponent(payment.gateway_reference);\n  const verifyResponse=await fetch("https://api.paystack.co"+verifyPath,{headers:{Authorization:"Bearer "+secret}});
  const verifyPayload=await verifyResponse.json().catch(()=>({}));
  if(!verifyResponse.ok||verifyPayload.status!==true||verifyPayload.data?.status!=="success"||verifyPayload.data?.currency!=="ZAR"){
   await admin.from("payments").update({refund_status:"failed"}).eq("id",payment.id);
   return reply({error:"Paystack could not verify the original successful ZAR transaction. No refund was submitted."},409);
  }
  if(Number(verifyPayload.data.amount)<cents){await admin.from("payments").update({refund_status:"failed"}).eq("id",payment.id);return reply({error:"Refund exceeds the verified transaction amount."},400);}
  const response=await fetch("https://api.paystack.co/refund",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({transaction:payment.gateway_transaction_id??payment.gateway_reference,amount:cents,currency:"ZAR",customer_note:String(input.reason??"Lotty Go ride refund").slice(0,300),merchant_note:"Lotty Go ride "+ride.id})});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.status!==true){await admin.from("payments").update({refund_status:"failed"}).eq("id",payment.id);return reply({error:payload.message??"Paystack did not accept the refund request."},400);}
  const providerStatus=String(payload.data?.status??"pending").toLowerCase();
  const mapped=providerStatus==="processed"?"processed":providerStatus==="processing"?"processing":providerStatus==="needs-attention"?"needs_attention":"pending";
  await admin.from("payments").update({refund_status:mapped,refund_reference:payload.data?.refund_reference ?? (String(payload.data?.id??"") || null)}).eq("id",payment.id);
  await admin.from("rides").update({refund_status:mapped==="processed"?"refunded":mapped==="pending"?"pending":"processing",refund_amount:amount}).eq("id",ride.id);
  return reply({submitted:true,refund_status:mapped,amount,currency:"ZAR",message:mapped==="processed"?"Paystack reports the refund as processed. Bank credit may take additional business days.":"Refund submitted to Paystack. Final status will update through the Paystack webhook."});
 }catch(e){return reply({error:e instanceof Error?e.message:"Refund could not be submitted."},500);}
});