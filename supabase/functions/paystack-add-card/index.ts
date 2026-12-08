import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "").trim();
  if (!token) return reply({ error: "Sign in to add a card." }, 401);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const secret = Deno.env.get("PAYSTACK_LIVE_SECRET_KEY") ?? Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  if (!url || !anon || !service || !secret.startsWith("sk_live_")) {
    return reply({ error: "Card verification is not available right now." }, 503);
  }

  const auth = createClient(url, anon, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return reply({ error: "Your session has expired. Sign in again." }, 401);
  if (!authData.user.email) return reply({ error: "Add an email address to your account before adding a card." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const reference = `lottygo-card-${authData.user.id.slice(0, 8)}-${crypto.randomUUID().replaceAll("-", "")}`;
  try {
    const { error: insertError } = await admin.from("rider_card_setup_sessions").insert({
      reference,
      rider_id: authData.user.id,
      amount: 1,
      status: "initializing",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    if (insertError) throw insertError;

    const response = await fetch("https://api.paystack.co/preauthorization/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: authData.user.email,
        amount: "100",
        currency: "ZAR",
        reference,
        expire_action: "release",
        expire_after_days: 1,
        callback_url: "https://oqcmwtfjgphumnhnjrpz.supabase.co/functions/v1/paystack-callback",
        metadata: {
          purpose: "ADD_CARD",
          rider_id: authData.user.id,
          platform: "Lotty Go",
        },
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.status !== true || typeof payload.data?.authorization_url !== "string") {
      await admin.from("rider_card_setup_sessions")
        .update({ status: "initialization_failed", updated_at: new Date().toISOString() })
        .eq("reference", reference);
      return reply({ error: payload.message ?? "Paystack could not start card verification. Please try again." }, 400);
    }

    return reply({ authorization_url: payload.data.authorization_url, reference });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Could not start card verification." }, 400);
  }
});
