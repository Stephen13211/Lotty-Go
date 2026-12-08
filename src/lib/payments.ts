
import { supabase } from "./supabase";

export type CardPaymentStart =
  | {
      authorization_url: string;
      reference: string;
      amount: number;
      currency: "ZAR";
    }
  | {
      reserved_without_checkout: true;
      reference: string;
      amount: number;
      reserved_amount: number;
      currency: "ZAR";
      card_last4?: string;
      card_brand?: string;
      message?: string;
    }
  | {
      already_authorised: true;
      reference: string;
      message: string;
    }
  | {
      already_paid: true;
      message: string;
    };

export type StitchTestPaymentStart = {
  test_mode: true;
  checkout_url: string;
  stitch_link_id: string;
  amount: number;
  currency: "ZAR";
};

export async function initiateCardPayment(
  rideId: string
): Promise<CardPaymentStart> {
  const { data, error } = await supabase.functions.invoke(
    "paystack-initiate-payment",
    { body: { ride_id: rideId } }
  );

  if (error) {
    let message = error.message;
    try {
      const details = await (error as any).context?.json?.();
      if (details?.error) message = details.error;
    } catch {}
    throw new Error(message || "Could not start card payment.");
  }

  if (data?.already_paid || data?.already_authorised || data?.reserved_without_checkout) return data as CardPaymentStart;

  if (typeof data?.authorization_url !== "string") {
    throw new Error(
      data?.error ?? "Paystack did not return a payment link."
    );
  }

  return data as CardPaymentStart;
}

export async function initiateStitchTestPayment(
  rideId: string
): Promise<StitchTestPaymentStart> {
  const { data, error } = await supabase.functions.invoke(
    "stitch-initiate-payment",
    { body: { ride_id: rideId } }
  );

  if (error) {
    let message = error.message;
    try {
      const details = await (error as any).context?.json?.();
      if (details?.error) message = details.error;
    } catch {}
    throw new Error(message || "Could not start Stitch test payment.");
  }

  if (
    data?.test_mode !== true ||
    typeof data?.checkout_url !== "string"
  ) {
    throw new Error(
      data?.error ?? "Stitch did not return a valid test checkout link."
    );
  }

  return data as StitchTestPaymentStart;
}
