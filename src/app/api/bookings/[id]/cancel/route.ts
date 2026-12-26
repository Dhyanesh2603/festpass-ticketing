import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { BookingError, cancelPendingBooking } from "@/lib/booking-service";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid booking ID." }, { status: 400 });
  }

  try {
    const booking = await cancelPendingBooking(id, auth.user.id);
    return NextResponse.json({ booking });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("POST /api/bookings/[id]/cancel error:", err);
    return NextResponse.json(
      { error: "Failed to release hold." },
      { status: 500 }
    );
  }
}
