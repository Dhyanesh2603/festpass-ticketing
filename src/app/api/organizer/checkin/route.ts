import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOrganizer } from "@/lib/auth";
import { validateAndCheckIn } from "@/lib/booking-service";

const checkInSchema = z.object({
  qrToken: z.string().trim().min(1).max(500).optional(),
  ticketCode: z.string().trim().min(1).max(60).optional(),
});

export async function POST(request: Request) {
  const auth = await requireOrganizer();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const parsed = checkInSchema.safeParse(body);
    if (!parsed.success || (!parsed.data.qrToken && !parsed.data.ticketCode)) {
      return NextResponse.json(
        { error: "Provide a scanned qrToken or ticketCode." },
        { status: 400 }
      );
    }

    const result = await validateAndCheckIn({
      qrToken: parsed.data.qrToken,
      ticketCode: parsed.data.ticketCode,
      organizerId: auth.user.id,
    });

    return NextResponse.json(
      {
        outcome: result.outcome,
        message: result.message,
        ticket: result.ticket ?? null,
      },
      { status: result.status }
    );
  } catch (err) {
    console.error("POST /api/organizer/checkin error:", err);
    return NextResponse.json(
      { error: "Check-in verification error. Please retry scan." },
      { status: 500 }
    );
  }
}
