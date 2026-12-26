import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import {
  BookingError,
  confirmBookingPayment,
  getBookingById,
  recordPaymentFailure,
} from "@/lib/booking-service";
import {
  createSimulatorSignature,
  isLiveRazorpayConfigured,
} from "@/lib/razorpay";

const simulateSchema = z.object({
  bookingId: z.string().uuid(),
  scenario: z.enum(["SUCCESS", "FAIL", "WEBHOOK_ONLY"]),
  paymentId: z.string().optional(),
});

/**
 * Interactive Razorpay Test Mode Simulator endpoint.
 * Strictly disabled whenever live RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are configured.
 */
export async function POST(request: Request) {
  if (isLiveRazorpayConfigured()) {
    return NextResponse.json(
      {
        error:
          "Test Mode Simulator is disabled because live Razorpay credentials are active.",
      },
      { status: 403 }
    );
  }

  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = simulateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid simulation request." },
        { status: 400 }
      );
    }

    const { booking } = await getBookingById(
      parsed.data.bookingId,
      auth.user.id,
      auth.user.role === "ORGANIZER"
    );

    if (!booking.razorpayOrderId) {
      return NextResponse.json(
        { error: "This booking does not have a payment order yet." },
        { status: 400 }
      );
    }

    const paymentId =
      parsed.data.paymentId || `pay_sim_${crypto.randomBytes(8).toString("hex")}`;

    if (parsed.data.scenario === "FAIL") {
      await recordPaymentFailure({
        bookingId: booking.id,
        razorpayOrderId: booking.razorpayOrderId,
        razorpayPaymentId: paymentId,
        reason: "Simulated Razorpay payment failure (insufficient funds / bank timeout).",
        source: "SIMULATOR_FAILED",
        requesterId: auth.user.id,
      });
      return NextResponse.json({
        scenario: "FAIL",
        paymentId,
        message:
          "Payment declined in Test Mode Simulator. Your 5-minute seat hold is still active — you can retry payment.",
      });
    }

    const signature = createSimulatorSignature(
      booking.razorpayOrderId,
      paymentId
    );

    if (parsed.data.scenario === "WEBHOOK_ONLY") {
      // Simulates client network drop where checkout callback never fires,
      // and Razorpay's asynchronous `payment.captured` webhook confirms the booking instead!
      const result = await confirmBookingPayment({
        bookingId: booking.id,
        razorpayOrderId: booking.razorpayOrderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
        source: "SIMULATOR_WEBHOOK",
        skipSignatureCheck: false,
        requesterId: auth.user.id,
        rawPayload: { event: "payment.captured", simulatedNetworkDrop: true },
      });
      return NextResponse.json({
        ...result,
        scenario: "WEBHOOK_ONLY",
        razorpay_order_id: booking.razorpayOrderId,
        razorpay_payment_id: paymentId,
      });
    }

    // Standard SUCCESS checkout path: returns signed Razorpay-like credentials for /api/payments/verify
    return NextResponse.json({
      scenario: "SUCCESS",
      razorpay_order_id: booking.razorpayOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("POST /api/payments/simulate error:", err);
    return NextResponse.json(
      { error: "Simulation failed." },
      { status: 500 }
    );
  }
}
