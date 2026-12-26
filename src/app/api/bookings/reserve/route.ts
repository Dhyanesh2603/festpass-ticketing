import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { BookingError, reserveSeats } from "@/lib/booking-service";

const reserveSchema = z.object({
  seatLabels: z.array(z.string().trim().min(2).max(5)).max(4).optional(),
  quantity: z.number().int().min(1).max(4).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = reserveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid reservation request." },
        { status: 400 }
      );
    }

    const headerKey = request.headers.get("x-idempotency-key") || undefined;
    const result = await reserveSeats({
      userId: auth.user.id,
      seatLabels: parsed.data.seatLabels,
      quantity: parsed.data.quantity,
      idempotencyKey: parsed.data.idempotencyKey || headerKey,
    });

    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code, details: err.details },
        { status: err.status }
      );
    }
    console.error("POST /api/bookings/reserve error:", err);
    return NextResponse.json(
      { error: "Unable to reserve seats right now. Please try again." },
      { status: 500 }
    );
  }
}
