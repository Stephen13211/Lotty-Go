import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return reply({ error: "Sign in required." }, 401);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const secret = Deno.env.get("PAYSTACK_LIVE_SECRET_KEY") ?? Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  if (!url || !anon || !service || !secret.startsWith("sk_live_")) return reply({ error: "Payment service is not configured." }, 503);
  const auth = createClient(url, anon, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return reply({ error: "Session expired. Sign in again." }, 401);
  let input: { ride_id?: string };
  try { input = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  if (!input.ride_id) return reply({ error: "Ride ID is required." }, 400);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  try {
    const { data: ride, error: rideError } = await admin.from("rides")
      .select("id,rider_id,driver_id,fare,payment_method,status,payment_status")
      .eq("id", input.ride_id).maybeSingle();
    if (rideError) throw rideError;
    if (!ride || ride.rider_id !== authData.user.id) return reply({ error: "Ride not found for this rider." }, 404);
    if (ride.payment_method !== "card" && ride.payment_method !== "eft") return reply({ error: "This ride is not set to an online payment method." }, 400);
    if (ride.status !== "accepted" || !ride.driver_id) return reply({ error: "A driver must accept the ride before card authorisation." }, 409);
    if (ride.payment_status === "reserved" || ride.payment_status === "paid") return reply({ already_authorised: true, message: "The card reservation is already confirmed." });
    if (!authData.user.email) return reply({ error: "Your account needs an email address for secure card authorisation." }, 400);
    const { data: driver, error: driverError } = await admin.from("driver_profiles")
      .select("application_status,payout_provider,payout_recipient_id,payout_status")
      .eq("user_id", ride.driver_id).maybeSingle();
    if (driverError) throw driverError;
    if (!driver || driver.application_status !== "approved" || driver.payout_provider !== "paystack" || !driver.payout_recipient_id || driver.payout_status !== "verified") {
      return reply({ error: "This driver's Paystack bank account has not been verified. Please choose cash or contact support." }, 409);
    }
    const { data: existingPayment, error: existingPaymentError } = await admin.from("payments")
      .select("gateway_reference,preauthorization_status,preauthorization_url,collection_status")
      .eq("ride_id", ride.id).maybeSingle();
    if (existingPaymentError) throw existingPaymentError;
    if (ride.payment_method === "eft" && existingPayment?.collection_status === "paid") return reply({ already_paid: true, message: "Your bank payment is confirmed." });
    if (ride.payment_method === "eft" && existingPayment?.collection_status === "pending" && existingPayment.preauthorization_url) return reply({ authorization_url: existingPayment.preauthorization_url, reference: existingPayment.gateway_reference, resumed: true, payment_method: "eft" });
    if (ride.payment_method === "card" && existingPayment?.preauthorization_status === "reserved") return reply({ already_authorised: true, message: "The card reservation is already confirmed." });
    if (existingPayment?.preauthorization_status === "initializing" && existingPayment.preauthorization_url) {
      return reply({ authorization_url: existingPayment.preauthorization_url, reference: existingPayment.gateway_reference, resumed: true });
    }
    if (existingPayment?.preauthorization_status === "initializing" || existingPayment?.preauthorization_status === "capturing" || existingPayment?.preauthorization_status === "releasing") {
      return reply({ error: "Card authorisation is already being processed. Wait for the payment status to update before trying again." }, 409);
    }
    const fare = Number(ride.fare);
    if (!Number.isFinite(fare) || fare < 1) return reply({ error: "Invalid estimated fare." }, 400);
    const reference = `lottygo-pre-${ride.id.replaceAll("-", "")}-${crypto.randomUUID().replaceAll("-", "")}`;
    const reserveAmount = Math.ceil(fare * 1.25 * 100) / 100;
    const amountCents = Math.round(reserveAmount * 100);
    const { error: saveError } = await admin.from("payments").upsert({
      ride_id: ride.id, rider_id: ride.rider_id, driver_id: ride.driver_id, total_fare: fare,
      preauthorization_amount: ride.payment_method === "card" ? reserveAmount : fare,
      preauthorization_status: ride.payment_method === "card" ? "initializing" : "not_started",
      preauthorization_url: null, captured_amount: 0,
      payment_method: ride.payment_method, driver_share: Math.round(fare * 82) / 100,
      lotty_share: Math.round((fare - Math.round(fare * 82) / 100) * 100) / 100,
      currency: "ZAR", gateway: "paystack", gateway_reference: reference,
      collection_status: "pending", driver_payout_status: "pending", lotty_settlement_status: "pending",
    }, { onConflict: "ride_id" });
    if (saveError) throw saveError;
    const { error: rideUpdateError } = await admin.from("rides").update({ payment_status: "pending" })
      .eq("id", ride.id).eq("payment_status", "unpaid");
    if (rideUpdateError) throw rideUpdateError;

    const split = {
      name: `Lotty Go ride ${ride.id.slice(0, 8)}`,
      type: "percentage",
      currency: "ZAR",
      subaccounts: [{ subaccount: driver.payout_recipient_id, share: 82 }],
      bearer_type: "account",
    };
    const metadata = { ride_id: ride.id, rider_id: ride.rider_id, driver_id: ride.driver_id, platform_share_percent: 18, driver_share_percent: 82 };
    if (ride.payment_method === "eft") {
      const bankResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authData.user.email, amount: String(Math.round(fare * 100)), currency: "ZAR", reference,
          channels: ["eft"], split,
          callback_url: "lottygo://payment-result", metadata,
        }),
      });
      const bankPayload = await bankResponse.json().catch(() => ({}));
      if (!bankResponse.ok || bankPayload.status !== true || !bankPayload.data?.authorization_url) {
        await admin.from("payments").update({ collection_status: "failed" }).eq("ride_id", ride.id).eq("gateway_reference", reference);
        return reply({ error: bankPayload.message ?? "Paystack could not start Instant EFT checkout. Check that Instant EFT is enabled for your Paystack account." }, 400);
      }
      await admin.from("payments").update({ preauthorization_url: bankPayload.data.authorization_url }).eq("ride_id", ride.id).eq("gateway_reference", reference);
      return reply({ authorization_url: bankPayload.data.authorization_url, reference, amount: fare, currency: "ZAR", payment_method: "eft" });
    }
    const { data: savedCard, error: savedCardError } = await admin.from("rider_saved_cards")
      .select("authorization_code,last4,brand").eq("rider_id", ride.rider_id).eq("reusable", true)
      .eq("is_default", true).limit(1).maybeSingle();
    if (savedCardError) throw savedCardError;
    if (savedCard?.authorization_code) {
      const reserveResponse = await fetch("https://api.paystack.co/preauthorization/reserve_authorization", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authData.user.email, amount: String(amountCents), currency: "ZAR", reference,
          authorization_code: savedCard.authorization_code, split, expire_action: "release", expire_after_days: 1,
          callback_url: "https://oqcmwtfjgphumnhnjrpz.supabase.co/functions/v1/paystack-callback", metadata,
        }),
      });
      const reservePayload = await reserveResponse.json().catch(() => ({}));
      if (reserveResponse.ok && reservePayload.status === true) {
        return reply({ reserved_without_checkout: true, reference, amount: fare, reserved_amount: reserveAmount, currency: "ZAR", card_last4: savedCard.last4, card_brand: savedCard.brand, message: "Your saved card was used. Waiting for Paystack to confirm the reservation." });
      }
      await admin.from("rider_saved_cards").update({ reusable: false, is_default: false, updated_at: new Date().toISOString() })
        .eq("rider_id", ride.rider_id).eq("authorization_code", savedCard.authorization_code);
      await admin.from("payments").update({ preauthorization_status: "capture_failed" }).eq("ride_id", ride.id).eq("gateway_reference", reference);
      await admin.from("rides").update({ payment_status: "unpaid" }).eq("id", ride.id).eq("payment_status", "pending");
      return reply({ error: reservePayload.message ?? "Your saved card could not be authorised. Please remove it and use another card." }, 400);
    }
    const initResponse = await fetch("https://api.paystack.co/preauthorization/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: authData.user.email, amount: String(amountCents), currency: "ZAR", reference, split,
        expire_action: "release", expire_after_days: 1,
        callback_url: "https://oqcmwtfjgphumnhnjrpz.supabase.co/functions/v1/paystack-callback", metadata,
      }),
    });
    const payload = await initResponse.json().catch(() => ({}));
    if (!initResponse.ok || payload.status !== true || !payload.data?.authorization_url) {
      await admin.from("payments").update({ preauthorization_status: "capture_failed" }).eq("ride_id", ride.id).eq("gateway_reference", reference);
      await admin.from("rides").update({ payment_status: "unpaid" }).eq("id", ride.id).eq("payment_status", "pending");
      return reply({ error: payload.message ?? "Paystack could not start the card reservation." }, 400);
    }
    await admin.from("payments").update({ preauthorization_url: payload.data.authorization_url }).eq("ride_id", ride.id).eq("gateway_reference", reference);
    return reply({ authorization_url: payload.data.authorization_url, reference, amount: fare, reserved_amount: reserveAmount, currency: "ZAR" });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Could not initiate card authorisation." }, 400);
  }
});