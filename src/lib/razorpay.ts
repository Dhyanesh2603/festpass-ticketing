import crypto from "node:crypto";
import Razorpay from "razorpay";
import type { PaymentMode } from "@/lib/types";

export function isLiveRazorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET &&
      process.env.RAZORPAY_KEY_ID.trim().length > 0 &&
      process.env.RAZORPAY_KEY_SECRET.trim().length > 0
  );
}

export function getPaymentMode(): PaymentMode {
  return isLiveRazorpayConfigured() ? "RAZORPAY_LIVE" : "SIMULATOR";
}

export function getPublicRazorpayKeyId(): string | null {
  if (!isLiveRazorpayConfigured()) return null;
  return (
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
    process.env.RAZORPAY_KEY_ID ||
    null
  );
}

function getSimulatorSecret(): string {
  const secret = process.env.RAZORPAY_SIMULATOR_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return (
        process.env.AUTH_SECRET || "festpass-simulator-production-fallback-key"
      );
    }
    return "dev-only-festpass-razorpay-simulator-secret";
  }
  return secret;
}

function createRazorpayClient(): Razorpay {
  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key_id || !key_secret) {
    throw new Error("Razorpay live credentials are not configured.");
  }
  return new Razorpay({ key_id, key_secret });
}

function timingSafeHexEquals(provided: string, expected: string): boolean {
  try {
    const a = Buffer.from(provided.trim().toLowerCase(), "utf8");
    const b = Buffer.from(expected.trim().toLowerCase(), "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function createPaymentOrder(params: {
  amountPaise: number;
  receipt: string;
  notes: Record<string, string>;
}): Promise<{ orderId: string; mode: PaymentMode; currency: string }> {
  if (isLiveRazorpayConfigured()) {
    const client = createRazorpayClient();
    const order = await client.orders.create({
      amount: params.amountPaise,
      currency: "INR",
      receipt: params.receipt,
      notes: params.notes,
    });
    return {
      orderId: order.id,
      mode: "RAZORPAY_LIVE",
      currency: order.currency || "INR",
    };
  }

  // Built-in Test Mode Simulator fallback when Razorpay keys are absent
  const simId = `order_sim_${crypto.randomBytes(8).toString("hex")}`;
  return {
    orderId: simId,
    mode: "SIMULATOR",
    currency: "INR",
  };
}

export function createSimulatorSignature(
  orderId: string,
  paymentId: string
): string {
  if (isLiveRazorpayConfigured()) {
    throw new Error(
      "Simulator signatures are disabled when live Razorpay keys are configured."
    );
  }
  return crypto
    .createHmac("sha256", getSimulatorSecret())
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
}

export function createSimulatorWebhookSignature(rawBody: string): string {
  if (isLiveRazorpayConfigured()) {
    throw new Error(
      "Simulator webhook signatures are disabled when live Razorpay keys are configured."
    );
  }
  return crypto
    .createHmac("sha256", getSimulatorSecret())
    .update(rawBody)
    .digest("hex");
}

export function verifyPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  mode: PaymentMode;
}): boolean {
  const secret =
    params.mode === "RAZORPAY_LIVE"
      ? process.env.RAZORPAY_KEY_SECRET
      : !isLiveRazorpayConfigured()
        ? getSimulatorSecret()
        : null;

  if (!secret) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");

  return timingSafeHexEquals(params.signature, expected);
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): { valid: boolean; mode: PaymentMode | null } {
  if (!signatureHeader) {
    return { valid: false, mode: null };
  }

  if (isLiveRazorpayConfigured()) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) return { valid: false, mode: null };
    const expected = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");
    return timingSafeHexEquals(signatureHeader, expected)
      ? { valid: true, mode: "RAZORPAY_LIVE" }
      : { valid: false, mode: null };
  }

  // Simulator webhook verification (only when live keys are absent)
  const expected = crypto
    .createHmac("sha256", getSimulatorSecret())
    .update(rawBody)
    .digest("hex");
  return timingSafeHexEquals(signatureHeader, expected)
    ? { valid: true, mode: "SIMULATOR" }
    : { valid: false, mode: null };
}

export async function issueRazorpayRefund(params: {
  paymentId: string;
  amountPaise: number;
  mode: PaymentMode;
  notes?: Record<string, string>;
}): Promise<{ refundId: string; simulated: boolean }> {
  if (params.mode === "RAZORPAY_LIVE" && isLiveRazorpayConfigured()) {
    const client = createRazorpayClient();
    const refund = await client.payments.refund(params.paymentId, {
      amount: params.amountPaise,
      speed: "normal",
      notes: params.notes,
    });
    return { refundId: refund.id, simulated: false };
  }

  const simRefundId = `rfnd_sim_${crypto.randomBytes(7).toString("hex")}`;
  return { refundId: simRefundId, simulated: true };
}
