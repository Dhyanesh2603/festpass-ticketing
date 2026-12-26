import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { runHoldSweep } from "@/lib/booking-service";

function isAuthorizedCron(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;
  const authHeader = request.headers.get("authorization") || "";
  const expected = `Bearer ${cronSecret}`;
  const a = Buffer.from(authHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleSweep(request: Request) {
  let authorized = isAuthorizedCron(request);
  if (!authorized) {
    const user = await getSessionUser();
    if (user?.role === "ORGANIZER") {
      authorized = true;
    }
  }

  if (!authorized) {
    return NextResponse.json(
      { error: "Unauthorized. Provide CRON_SECRET bearer token or organizer session." },
      { status: 401 }
    );
  }

  try {
    const expiredCount = await runHoldSweep();
    return NextResponse.json({
      ok: true,
      expiredCount,
      sweptAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Cron expire-holds error:", err);
    return NextResponse.json(
      { error: "Failed to sweep expired holds." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return handleSweep(request);
}

export async function POST(request: Request) {
  return handleSweep(request);
}
