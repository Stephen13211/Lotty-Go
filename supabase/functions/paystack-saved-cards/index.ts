import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"").trim();
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
 if(!token||!url||!anon||!service)return reply({error:"Sign in required."},401);
 const auth=createClient(url,anon,{auth:{persistSession:false}}),{data:ad,error:ae}=await auth.auth.getUser(token);
 if(ae||!ad.user)return reply({error:"Session expired. Sign in again."},401);
 const admin=createClient(url,service,{auth:{persistSession:false}});
 let body:any;try{body=await req.json();}catch{return reply({error:"Invalid request."},400);}
 try{
  if(body.action==="list"){
   const {data,error}=await admin.from("rider_saved_cards").select("id,last4,exp_month,exp_year,brand,card_type,bank,reusable,is_default,created_at").eq("rider_id",ad.user.id).eq("reusable",true).order("is_default",{ascending:false}).order("created_at",{ascending:false});
   if(error)throw error;return reply({cards:data??[]});
  }
  if(body.action==="delete"){
   if(typeof body.card_id!=="string")return reply({error:"Card ID is required."},400);
   const {data:target,error:targetError}=await admin.from("rider_saved_cards").select("id,is_default").eq("id",body.card_id).eq("rider_id",ad.user.id).maybeSingle();
   if(targetError)throw targetError;if(!target)return reply({deleted:true});
   const {error}=await admin.from("rider_saved_cards").delete().eq("id",body.card_id).eq("rider_id",ad.user.id);
   if(error)throw error;
   if(target.is_default){
    const {data:nextCard,error:nextError}=await admin.from("rider_saved_cards").select("id").eq("rider_id",ad.user.id).eq("reusable",true).order("created_at",{ascending:true}).limit(1).maybeSingle();
    if(nextError)throw nextError;
    if(nextCard){const {error:setError}=await admin.from("rider_saved_cards").update({is_default:true,updated_at:new Date().toISOString()}).eq("id",nextCard.id);if(setError)throw setError;}
   }
   return reply({deleted:true});
  }
  if(body.action==="default"){
   if(typeof body.card_id!=="string")return reply({error:"Card ID is required."},400);
   const {data:card,error:ce}=await admin.from("rider_saved_cards").select("id").eq("id",body.card_id).eq("rider_id",ad.user.id).eq("reusable",true).maybeSingle();
   if(ce)throw ce;if(!card)return reply({error:"Saved card not found."},404);
   const {error:clearError}=await admin.from("rider_saved_cards").update({is_default:false,updated_at:new Date().toISOString()}).eq("rider_id",ad.user.id);
   if(clearError)throw clearError;
   const {error:setError}=await admin.from("rider_saved_cards").update({is_default:true,updated_at:new Date().toISOString()}).eq("id",body.card_id).eq("rider_id",ad.user.id);
   if(setError)throw setError;return reply({updated:true});
  }
  return reply({error:"Unknown action."},400);
 }catch(e){return reply({error:e instanceof Error?e.message:"Saved cards request failed."},400);}
});