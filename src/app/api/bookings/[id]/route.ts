import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { BookingError, getBookingById } from "@/lib/booking-service";
import { getPublicRazorpayKeyId } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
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
    const data = await getBookingById(
      id,
      auth.user.id,
      auth.user.role === "ORGANIZER"
    );
    return NextResponse.json({
      ...data,
      razorpayKeyId: getPublicRazorpayKeyId(),
    });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("GET /api/bookings/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to fetch booking." },
      { status: 500 }
    );
  }
}
