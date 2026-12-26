import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getUserBookings } from "@/lib/booking-service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const bookings = await getUserBookings(auth.user.id);
    return NextResponse.json({
      bookings,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    console.error("GET /api/bookings error:", err);
    return NextResponse.json(
      { error: "Failed to load your bookings." },
      { status: 500 }
    );
  }
}
