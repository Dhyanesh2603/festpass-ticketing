"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  Smartphone,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { CountdownTimer } from "@/components/CountdownTimer";
import { formatDateTime, formatINR } from "@/lib/format";
import type { BookingView } from "@/lib/types";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (
        event: string,
        cb: (res: {
          error?: { description?: string; metadata?: { payment_id?: string } };
        }) => void
      ) => void;
    };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function CheckoutPage({
  params,
}: {
  params: Promise<{ bookingId: string }>;
}) {
  const { bookingId } = use(params);
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [booking, setBooking] = useState<BookingView | null>(null);
  const [serverTime, setServerTime] = useState<string>(
    new Date().toISOString()
  );
  const [razorpayKeyId, setRazorpayKeyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [method, setMethod] = useState<"UPI" | "CARD" | "NETBANKING">("UPI");
  const [message, setMessage] = useState<{
    type: "error" | "success" | "info";
    text: string;
  } | null>(null);

  const loadBooking = useCallback(async () => {
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        router.push(`/auth/login?next=/checkout/${bookingId}`);
        return;
      }
      const data = (await res.json()) as {
        booking?: BookingView;
        serverTime?: string;
        razorpayKeyId?: string | null;
        error?: string;
      };
      if (!res.ok || !data.booking) {
        setMessage({
          type: "error",
          text: data.error || "Booking not found.",
        });
        return;
      }
      setBooking(data.booking);
      if (data.serverTime) setServerTime(data.serverTime);
      setRazorpayKeyId(data.razorpayKeyId ?? null);
    } catch {
      setMessage({ type: "error", text: "Failed to load checkout details." });
    } finally {
      setLoading(false);
    }
  }, [bookingId, router]);

  useEffect(() => {
    if (!authLoading) {
      if (!user) {
        router.push(`/auth/login?next=/checkout/${bookingId}`);
      } else {
        void loadBooking();
      }
    }
  }, [authLoading, user, bookingId, loadBooking, router]);

  async function handleLiveRazorpayPay() {
    if (!booking || !booking.razorpayOrderId || !razorpayKeyId) return;
    setBusy(true);
    setMessage(null);

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      setBusy(false);
      setMessage({
        type: "error",
        text: "Could not load Razorpay Checkout SDK. Check your internet connection.",
      });
      return;
    }

    const rzp = new window.Razorpay({
      key: razorpayKeyId,
      amount: booking.amountPaise,
      currency: booking.currency,
      name: "FestPass · AURA '26",
      description: `Seats: ${booking.seatLabels.join(", ")} (${booking.bookingRef})`,
      order_id: booking.razorpayOrderId,
      prefill: {
        name: user?.name || "",
        email: user?.email || "",
        contact: user?.phone || "",
      },
      theme: { color: "#E04F2E" },
      handler: async (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        try {
          const verifyRes = await fetch("/api/payments/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bookingId: booking.id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }),
          });
          const data = (await verifyRes.json()) as {
            outcome?: string;
            message?: string;
            error?: string;
          };
          if (!verifyRes.ok) {
            setMessage({
              type: "error",
              text: data.error || "Payment verification failed.",
            });
          } else {
            setMessage({
              type: data.outcome === "REFUND_REQUIRED" ? "error" : "success",
              text: data.message || "Payment confirmed!",
            });
          }
          await loadBooking();
        } finally {
          setBusy(false);
        }
      },
      modal: {
        ondismiss: () => {
          setBusy(false);
        },
      },
    });

    rzp.on("payment.failed", async (failRes) => {
      await fetch("/api/payments/fail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          razorpayOrderId: booking.razorpayOrderId,
          razorpayPaymentId: failRes.error?.metadata?.payment_id,
          reason:
            failRes.error?.description || "Payment declined in Razorpay popup.",
        }),
      });
      setMessage({
        type: "error",
        text: `${failRes.error?.description || "Payment failed."} Your seat hold stays active so you can retry.`,
      });
      await loadBooking();
      setBusy(false);
    });

    rzp.open();
  }

  async function handleSimulatorAction(
    scenario: "SUCCESS" | "FAIL" | "WEBHOOK_ONLY"
  ) {
    if (!booking) return;
    setBusy(true);
    setMessage(null);
    try {
      const simRes = await fetch("/api/payments/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id, scenario }),
      });
      const simData = (await simRes.json()) as {
        razorpay_order_id?: string;
        razorpay_payment_id?: string;
        razorpay_signature?: string;
        outcome?: string;
        message?: string;
        error?: string;
      };

      if (!simRes.ok) {
        setMessage({
          type: "error",
          text: simData.error || "Simulator action failed.",
        });
        setShowSimulator(false);
        await loadBooking();
        return;
      }

      if (scenario === "FAIL") {
        setShowSimulator(false);
        setMessage({
          type: "error",
          text:
            simData.message ||
            "Payment failed. Your seat hold remains active so you can retry.",
        });
        await loadBooking();
        return;
      }

      if (scenario === "WEBHOOK_ONLY") {
        setShowSimulator(false);
        setMessage({
          type: simData.outcome === "REFUND_REQUIRED" ? "error" : "success",
          text:
            simData.outcome === "REFUND_REQUIRED"
              ? simData.message || "Late payment flagged for refund."
              : "Webhook recovered! Even though the client callback dropped, the signed payment.captured webhook confirmed your booking and minted QR tickets.",
        });
        await loadBooking();
        return;
      }

      const verifyRes = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          razorpay_order_id: simData.razorpay_order_id,
          razorpay_payment_id: simData.razorpay_payment_id,
          razorpay_signature: simData.razorpay_signature,
        }),
      });
      const verifyData = (await verifyRes.json()) as {
        outcome?: string;
        message?: string;
        error?: string;
      };
      setShowSimulator(false);

      if (!verifyRes.ok) {
        setMessage({
          type: "error",
          text: verifyData.error || "Payment verification failed.",
        });
      } else {
        setMessage({
          type:
            verifyData.outcome === "REFUND_REQUIRED" ? "error" : "success",
          text: verifyData.message || "Payment confirmed!",
        });
      }
      await loadBooking();
    } catch {
      setMessage({ type: "error", text: "Network error during checkout." });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelHold() {
    if (!booking) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/cancel`, {
        method: "POST",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMessage({
          type: "error",
          text: data.error || "Could not release hold.",
        });
        await loadBooking();
        return;
      }
      router.push("/");
    } finally {
      setBusy(false);
    }
  }

  if (loading || authLoading) {
    return (
      <div className="mx-auto my-8 max-w-2xl">
        <div className="h-96 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="editorial-card mx-auto my-12 max-w-lg rounded-2xl p-8 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-[#BE123C]" />
        <p className="mt-3 text-sm text-[#5C574F]">
          {message?.text || "Booking not found."}
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#161412] px-4 py-2 text-sm font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Seat Map
        </Link>
      </div>
    );
  }

  const isPending = booking.status === "PENDING";
  const isConfirmed = booking.status === "CONFIRMED";
  const isRefund =
    booking.status === "REFUND_REQUIRED" || booking.status === "REFUNDED";

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C574F] transition hover:text-[#161412]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Event &amp; Seat Map
      </Link>

      <div className="editorial-card overflow-hidden rounded-2xl p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E6E1D8] pb-5">
          <div>
            <span className="font-mono text-xs font-medium text-[#8C857B]">
              BOOKING REF · {booking.bookingRef}
            </span>
            <h1 className="font-display mt-1 text-2xl font-bold text-[#161412]">
              {isConfirmed
                ? "Booking Confirmed"
                : isPending
                  ? "Complete Your Payment"
                  : isRefund
                    ? "Payment Flagged for Refund"
                    : `Booking ${booking.status}`}
            </h1>
          </div>
          <span
            className={`rounded-full border px-3 py-1 font-mono text-xs font-semibold ${
              isConfirmed
                ? "border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]"
                : isPending
                  ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                  : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
            }`}
          >
            {booking.status}
          </span>
        </div>

        {/* Countdown */}
        {isPending && (
          <div className="mt-5">
            <CountdownTimer
              expiresAt={booking.expiresAt}
              serverTime={serverTime}
              onExpire={() => void loadBooking()}
            />
          </div>
        )}

        {/* Status feedback */}
        {message && (
          <div
            className={`mt-5 flex items-start gap-2.5 rounded-xl border p-4 text-sm font-medium ${
              message.type === "success"
                ? "border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]"
                : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
            }`}
          >
            {message.type === "success" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            )}
            <span>{message.text}</span>
          </div>
        )}

        {/* Booking Details */}
        <div className="mt-6 space-y-3 rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-5 text-sm">
          <DetailRow label="Event" value="AURA '26 — Mainstage Live Night" />
          <DetailRow
            label="Reserved Seats"
            value={
              <span className="font-mono font-bold text-[#E04F2E]">
                {booking.seatLabels.join(", ")} ({booking.seatCount})
              </span>
            }
          />
          <DetailRow
            label="Order ID"
            value={
              <span className="font-mono text-xs text-[#5C574F]">
                {booking.razorpayOrderId || "Pending"}
              </span>
            }
          />
          {booking.razorpayPaymentId && (
            <DetailRow
              label="Payment ID"
              value={
                <span className="font-mono text-xs font-semibold text-[#15803D]">
                  {booking.razorpayPaymentId}
                </span>
              }
            />
          )}
          {booking.paymentVerifiedVia && (
            <DetailRow
              label="Verified Via"
              value={
                <span className="font-mono text-xs text-[#5C574F]">
                  {booking.paymentVerifiedVia}
                </span>
              }
            />
          )}
          {booking.refundId && (
            <DetailRow
              label="Refund ID"
              value={
                <span className="font-mono text-xs font-semibold text-[#0F766E]">
                  {booking.refundId}
                </span>
              }
            />
          )}
          {booking.confirmedAt && (
            <DetailRow
              label="Confirmed At"
              value={formatDateTime(booking.confirmedAt)}
            />
          )}
          <div className="flex items-center justify-between border-t border-[#E6E1D8] pt-3">
            <span className="font-bold text-[#161412]">Total Amount</span>
            <span className="font-mono text-2xl font-bold text-[#161412]">
              {formatINR(booking.amountPaise)}
            </span>
          </div>
        </div>

        {/* Actions */}
        {isPending && (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                booking.paymentMode === "RAZORPAY_LIVE"
                  ? void handleLiveRazorpayPay()
                  : setShowSimulator(true)
              }
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#E04F2E] px-5 py-3.5 text-sm font-bold text-white transition hover:bg-[#C73E1F] disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              {booking.paymentMode === "RAZORPAY_LIVE"
                ? `Pay ${formatINR(booking.amountPaise)} via Razorpay Test Mode`
                : `Pay ${formatINR(booking.amountPaise)} (Test Mode Simulator)`}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCancelHold()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#DDD6CA] bg-white px-4 py-2.5 text-xs font-semibold text-[#5C574F] transition hover:border-[#FECDD3] hover:bg-[#FFF1F2] hover:text-[#BE123C] disabled:opacity-50"
            >
              Release Seats &amp; Cancel Hold
            </button>

            {booking.failureReason && (
              <p className="text-center text-xs font-medium text-[#B45309]">
                Last attempt: {booking.failureReason}
              </p>
            )}
          </div>
        )}

        {isConfirmed && (
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/tickets"
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#15803D] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#166534]"
            >
              <CheckCircle2 className="h-4 w-4" />
              View Your QR Tickets
            </Link>
            <Link
              href="/"
              className="flex items-center justify-center rounded-xl border border-[#DDD6CA] bg-white px-4 py-3 text-sm font-semibold text-[#161412] hover:bg-[#F3EFE8]"
            >
              Event Home
            </Link>
          </div>
        )}

        {!isPending && !isConfirmed && (
          <div className="mt-6 space-y-3">
            {(booking.failureReason || booking.refundReason) && (
              <p className="rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-3 text-xs text-[#5C574F]">
                {booking.refundReason || booking.failureReason}
              </p>
            )}
            <Link
              href="/"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#161412] px-5 py-3 text-sm font-bold text-white hover:bg-[#2C2824]"
            >
              Select Available Seats Again
            </Link>
          </div>
        )}
      </div>

      {/* Built-in Razorpay Test Mode Simulator Modal (Crisp Light Sheet) */}
      {showSimulator && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#161412]/50 p-4 backdrop-blur-xs">
          <div className="editorial-card-elevated w-full max-w-md overflow-hidden rounded-2xl bg-white">
            <div className="flex items-center justify-between border-b border-[#E6E1D8] bg-[#161412] px-5 py-4 text-white">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#D6CFC3]">
                  Razorpay Test Mode Simulator
                </p>
                <h2 className="font-display text-lg font-bold">
                  FestPass · {formatINR(booking.amountPaise)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSimulator(false)}
                className="rounded-lg p-1 text-white/70 hover:bg-white/15 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <p className="text-xs leading-relaxed text-[#5C574F]">
                Live Razorpay Test API keys are not configured in this
                environment, so this simulator runs the{" "}
                <span className="font-semibold text-[#161412]">
                  exact same HMAC-SHA256 signature verification &amp; idempotent
                  webhook pipeline
                </span>
                .
              </p>

              {/* Payment method tabs */}
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "UPI", label: "UPI / GPay", icon: Smartphone },
                    { id: "CARD", label: "Test Card", icon: CreditCard },
                    { id: "NETBANKING", label: "NetBank", icon: ShieldCheck },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMethod(id)}
                    className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-[11px] font-semibold transition ${
                      method === id
                        ? "border-[#161412] bg-[#FAF8F5] text-[#161412]"
                        : "border-[#E6E1D8] bg-white text-[#8C857B] hover:text-[#161412]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSimulatorAction("SUCCESS")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#166534] disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Simulate Payment Success
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSimulatorAction("WEBHOOK_ONLY")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-4 py-2.5 text-xs font-semibold text-[#0F766E] transition hover:bg-[#CCFBF1] disabled:opacity-50"
                >
                  <WifiOff className="h-4 w-4" />
                  Simulate Client Drop + Webhook Recovery
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSimulatorAction("FAIL")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-xs font-semibold text-[#BE123C] transition hover:bg-[#FFE4E6] disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  Simulate Bank Decline / Failure
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-[#5C574F]">{label}</span>
      <span className="text-right font-medium text-[#161412]">{value}</span>
    </div>
  );
}
