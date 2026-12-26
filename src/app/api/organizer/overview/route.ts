import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth";
import { getOrganizerOverview } from "@/lib/booking-service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireOrganizer();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const overview = await getOrganizerOverview();
    return NextResponse.json(overview);
  } catch (err) {
    console.error("GET /api/organizer/overview error:", err);
    return NextResponse.json(
      { error: "Failed to load organizer dashboard." },
      { status: 500 }
    );
  }
}
