import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOrganizer } from "@/lib/auth";
import { BookingError, processRefundForBooking } from "@/lib/booking-service";

const refundSchema = z.object({
  bookingId: z.string().uuid(),
});

export async function POST(request: Request) {
  const auth = await requireOrganizer();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = refundSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid booking ID." },
        { status: 400 }
      );
    }

    const booking = await processRefundForBooking({
      bookingId: parsed.data.bookingId,
      organizerId: auth.user.id,
    });
    return NextResponse.json({
      booking,
      message: `Refund ${booking.refundId} processed successfully.`,
    });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("POST /api/organizer/refund error:", err);
    return NextResponse.json(
      { error: "Failed to process refund." },
      { status: 500 }
    );
  }
}
