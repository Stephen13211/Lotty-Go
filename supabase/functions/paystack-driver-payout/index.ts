import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

async function paystack(path: string, method: "GET" | "POST" | "PUT", body?: Record<string, unknown>) {
  const secret = Deno.env.get("PAYSTACK_LIVE_SECRET_KEY") ?? Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  if (!secret.startsWith("sk_live_")) throw new Error("Live Paystack payouts are not configured.");
  const response = await fetch("https://api.paystack.co" + path, {
    method, headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== true) throw new Error(payload.message || `Paystack request failed (${response.status}).`);
  return payload.data;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "").trim();
  if (!token) return json({ error: "Please sign in again." }, 401);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "Payout service is not configured." }, 503);
  const auth = createClient(url, anon, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Your session is invalid. Please sign in again." }, 401);
  let input: Record<string, unknown>;
  try { input = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const admin = createClient(url, service, { auth: { persistSession: false } });

  try {
    if (input.action === "list_banks") {
      const data = await paystack("/bank?currency=ZAR&enabled_for_verification=true&perPage=100", "GET");
      return json({ banks: Array.isArray(data) ? data.filter((b: any) => b.active && !b.is_deleted).map((b: any) => ({ name: b.name, code: b.code })) : [] });
    }

    const { data: profile, error: profileError } = await admin.from("driver_profiles")
      .select("user_id,application_status,legal_name,phone,payout_recipient_id,payout_transfer_recipient_code,payout_status")
      .eq("user_id", authData.user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile || profile.application_status !== "approved") return json({ error: "Your driver application must be approved before payout setup." }, 403);

    if (input.action === "refresh_status") {
      if (!profile.payout_recipient_id || !profile.payout_transfer_recipient_code) {
        return json({ payout_status: "pending", message: "Complete the bank connection first." }, 409);
      }
      const subaccount = await paystack("/subaccount/" + encodeURIComponent(profile.payout_recipient_id), "GET");
      const verified = subaccount.is_verified === true;
      const { error } = await admin.from("driver_profiles").update({
        payout_status: verified ? "verified" : "pending",
        updated_at: new Date().toISOString(),
      }).eq("user_id", authData.user.id);
      if (error) throw error;
      return json({ payout_status: verified ? "verified" : "pending", account_name: profile.payout_account_name, bank_name: profile.payout_bank_name, account_last4: profile.payout_account_last4, message: verified ? "Paystack confirms this bank account is verified." : "Paystack has not verified this bank account yet. Card payouts remain disabled." });
    }

    if (input.action !== "create_recipient" && input.action !== "replace_recipient") return json({ error: "Unsupported action." }, 400);
    const bankCode = String(input.bank_code ?? "").trim();
    const accountNumber = String(input.account_number ?? "").replace(/\\s+/g, "");
    const accountName = String(input.account_name ?? profile.legal_name ?? "").trim();
    if (!/^\\d{4,10}$/.test(bankCode)) return json({ error: "Choose a valid South African bank." }, 400);
    if (!/^\\d{4,20}$/.test(accountNumber)) return json({ error: "Enter a valid bank account number." }, 400);
    if (accountName.length < 3 || accountName.length > 100) return json({ error: "Enter the account holder's name as registered with the bank." }, 400);
    if (input.action === "create_recipient" && profile.payout_transfer_recipient_code) return json({ already_connected: true, payout_status: profile.payout_status, message: "A bank payout recipient is already connected. Use Change bank account to replace it." });

    const email = authData.user.email ?? "";
    const subaccount = await paystack("/subaccount", "POST", {
      business_name: accountName.slice(0, 100),
      settlement_bank: bankCode,
      account_number: accountNumber,
      percentage_charge: 18,
      description: "Lotty Go driver payout account",
      primary_contact_name: accountName,
      primary_contact_email: email || undefined,
      primary_contact_phone: profile.phone || undefined,
      metadata: JSON.stringify({ lotty_go_driver_id: authData.user.id, account_type: String(input.account_type ?? "personal") }),
    });
    const subaccountCode = String(subaccount.subaccount_code ?? "");
    if (!/^ACCT_/.test(subaccountCode)) throw new Error("Paystack did not return a valid subaccount code.");

    const recipient = await paystack("/transferrecipient", "POST", {
      type: "basa",
      name: accountName,
      account_number: accountNumber,
      bank_code: bankCode,
      currency: "ZAR",
      description: "Lotty Go driver earnings",
      metadata: { lotty_go_driver_id: authData.user.id },
    });
    const recipientCode = String(recipient.recipient_code ?? "");
    if (!/^RCP_/.test(recipientCode) || recipient.active !== true) throw new Error("Paystack did not return an active bank transfer recipient.");

    const verified = subaccount.is_verified === true;
    const { error: saveError } = await admin.from("driver_profiles").update({
      payout_provider: "paystack",
      payout_recipient_id: subaccountCode,
      payout_transfer_recipient_code: recipientCode,
      payout_account_name: accountName,
      payout_bank_name: String(recipient.details?.bank_name ?? ""),
      payout_account_last4: accountNumber.slice(-4),
      payout_status: verified ? "verified" : "pending",
      updated_at: new Date().toISOString(),
    }).eq("user_id", authData.user.id);
    if (saveError) throw new Error("Paystack created the bank records, but Lotty Go could not save their references. Contact support before retrying.");

    return json({
      success: true, payout_status: verified ? "verified" : "pending",
      payout_recipient_id: subaccountCode, payout_transfer_recipient_code: recipientCode,
      account_name: accountName, bank_name: recipient.details?.bank_name ?? null,
      account_last4: accountNumber.slice(-4), is_verified: verified,
      message: verified
        ? "Paystack created and verified the driver bank account. It is ready for payouts."
        : "Paystack created the driver bank account and transfer recipient. Paystack verification is still pending, so card payouts remain disabled until it is confirmed.",
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Payout setup failed." }, 400);
  }
});
