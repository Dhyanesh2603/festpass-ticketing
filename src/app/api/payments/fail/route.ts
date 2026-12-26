import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { BookingError, recordPaymentFailure } from "@/lib/booking-service";

const failSchema = z.object({
  bookingId: z.string().uuid().optional(),
  razorpayOrderId: z.string().min(4).optional(),
  razorpayPaymentId: z.string().optional(),
  reason: z.string().trim().min(1).max(300).default("Payment was declined or cancelled."),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = failSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
    }

    await recordPaymentFailure({
      bookingId: parsed.data.bookingId,
      razorpayOrderId: parsed.data.razorpayOrderId,
      razorpayPaymentId: parsed.data.razorpayPaymentId,
      reason: parsed.data.reason,
      source: "CHECKOUT_FAILED",
      requesterId: auth.user.id,
    });

    return NextResponse.json({
      ok: true,
      message: "Payment failure recorded. Your seat hold remains active until the timer expires so you can retry.",
    });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("POST /api/payments/fail error:", err);
    return NextResponse.json({ error: "Failed to record failure." }, { status: 500 });
  }
}
