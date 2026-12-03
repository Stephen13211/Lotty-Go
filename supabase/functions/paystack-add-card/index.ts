import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve((req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 return new Response(JSON.stringify({error:"Separate card verification is disabled. Your card is saved after your first successful card ride payment when Paystack marks it reusable. No verification fee or hold is taken."}),{status:410,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
});