import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { BookingError, getEventAndSeats } from "@/lib/booking-service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getSessionUser();
    const snapshot = await getEventAndSeats(user?.id ?? null);
    return NextResponse.json(snapshot);
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("GET /api/event error:", err);
    return NextResponse.json(
      { error: "Failed to load event availability." },
      { status: 500 }
    );
  }
}
