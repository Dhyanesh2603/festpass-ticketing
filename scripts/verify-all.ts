import "dotenv/config";
import dotenv from "dotenv";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { Pool } from "pg";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:3000";
const SIM_SECRET =
  process.env.RAZORPAY_SIMULATOR_SECRET ||
  "dev-only-festpass-razorpay-simulator-secret";
const CRON_SECRET = process.env.CRON_SECRET || "";

function signWebhook(rawBody: string): string {
  return crypto.createHmac("sha256", SIM_SECRET).update(rawBody).digest("hex");
}

function getCookieFromResponse(res: Response): string {
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  for (const sc of setCookies) {
    const pair = sc.split(";")[0];
    if (pair.startsWith("festpass_session=")) return pair;
  }
  return "";
}

async function jsonReq(
  urlPath: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.cookie ? { Cookie: options.cookie } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data, res };
}

async function createPool(): Promise<Pool> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  assert.ok(url, "DATABASE_URL must be set");
  const isLocal = url.includes("localhost") || url.includes("127.0.0.1");
  return new Pool({
    connectionString: url,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });
}

async function run() {
  const pool = await createPool();
  const runTag = `stress_${Date.now()}`;
  const createdEmails: string[] = [];

  async function registerUser(idx: number) {
    const email = `${runTag}_${idx}@test.local`;
    createdEmails.push(email);
    const r = await jsonReq("/api/auth/register", {
      method: "POST",
      body: {
        name: `Stress User ${idx}`,
        email,
        password: "Password@123",
      },
    });
    assert.equal(
      r.status,
      201,
      `Expected 201 registering ${email}, got ${r.status}: ${JSON.stringify(r.data)}`
    );
    const cookie = getCookieFromResponse(r.res);
    assert.ok(cookie, `Missing session cookie for ${email}`);
    return { email, cookie, id: (r.data.user as { id: string }).id };
  }

  try {
    console.log(`\n=== FestPass Verification Suite (${BASE_URL}) ===\n`);

    // 1. Ensure clean starting state before test
    const pre = await pool.query<{ booked: string; held: string }>(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'BOOKED')::text AS booked,
        COUNT(*) FILTER (WHERE status = 'HELD')::text AS held
       FROM seats`
    );
    assert.equal(
      pre.rows[0].booked,
      "0",
      "Expected 0 booked seats before running stress suite"
    );
    assert.equal(
      pre.rows[0].held,
      "0",
      "Expected 0 held seats before running stress suite"
    );

    // 2. RBAC verification
    console.log("[1/8] Checking RBAC access controls...");
    const unauth1 = await jsonReq("/api/bookings");
    const unauth2 = await jsonReq("/api/organizer/overview");
    const unauth3 = await jsonReq("/api/organizer/checkin", {
      method: "POST",
      body: { ticketCode: "FAKE" },
    });
    assert.equal(unauth1.status, 401);
    assert.equal(unauth2.status, 401);
    assert.equal(unauth3.status, 401);

    const attendeeLogin = await jsonReq("/api/auth/login", {
      method: "POST",
      body: { email: "attendee@festpass.edu", password: "Attendee@123" },
    });
    assert.equal(attendeeLogin.status, 200);
    const attendeeCookie = getCookieFromResponse(attendeeLogin.res);

    const orgForbidden = await jsonReq("/api/organizer/overview", {
      cookie: attendeeCookie,
    });
    const checkinForbidden = await jsonReq("/api/organizer/checkin", {
      method: "POST",
      cookie: attendeeCookie,
      body: { ticketCode: "FAKE" },
    });
    assert.equal(orgForbidden.status, 403);
    assert.equal(checkinForbidden.status, 403);

    const organizerLogin = await jsonReq("/api/auth/login", {
      method: "POST",
      body: { email: "organizer@festpass.edu", password: "Organizer@123" },
    });
    assert.equal(organizerLogin.status, 200);
    const orgCookie = getCookieFromResponse(organizerLogin.res);

    const orgAllowed = await jsonReq("/api/organizer/overview", {
      cookie: orgCookie,
    });
    assert.equal(orgAllowed.status, 200);
    console.log("  ✓ RBAC passed (401 unauth, 403 attendee, 200 organizer)");

    // 3. Register 30 users for concurrency tests
    console.log("[2/8] Registering 30 concurrent stress-test attendees...");
    const users = await Promise.all(
      Array.from({ length: 30 }, (_, i) => registerUser(i + 1))
    );
    console.log("  ✓ 30 attendees registered");

    // 4. Exact-seat contention: 30 simultaneous requests for A1
    console.log("[3/8] Stress test: 30 users competing simultaneously for seat A1...");
    const a1Results = await Promise.all(
      users.map((u) =>
        jsonReq("/api/bookings/reserve", {
          method: "POST",
          cookie: u.cookie,
          body: { seatLabels: ["A1"] },
        })
      )
    );
    const a1Winners = a1Results.filter((r) => r.status === 201);
    const a1Conflicts = a1Results.filter((r) => r.status === 409);
    const a1Errors = a1Results.filter((r) => r.status >= 500);
    assert.equal(a1Errors.length, 0, `Unexpected 5xx errors: ${JSON.stringify(a1Errors)}`);
    assert.equal(
      a1Winners.length,
      1,
      `Expected EXACTLY 1 winner for A1, got ${a1Winners.length}`
    );
    assert.equal(
      a1Conflicts.length,
      29,
      `Expected 29 conflicts for A1, got ${a1Conflicts.length}`
    );
    const winnerIdx = a1Results.findIndex((r) => r.status === 201);
    const winnerUser = users[winnerIdx];
    const winnerBooking = a1Winners[0].data.booking as {
      id: string;
      razorpayOrderId: string;
    };
    console.log(
      `  ✓ EXACTLY 1 winner for A1 (${winnerUser.email}), 29 rejected with 409`
    );

    // 5. High-demand capacity overflow wave: 29 users each auto-pick 4 seats (116 > 99 free!)
    console.log("[4/8] Stress test: 29 users auto-picking 4 seats each (116 demand > 99 left)...");
    const losers = users.filter((_, i) => i !== winnerIdx);
    const waveResults = await Promise.all(
      losers.map((u) =>
        jsonReq("/api/bookings/reserve", {
          method: "POST",
          cookie: u.cookie,
          body: { quantity: 4 },
        })
      )
    );
    const waveWinners = waveResults.filter((r) => r.status === 201);
    const waveErrors = waveResults.filter((r) => r.status >= 500);
    assert.equal(waveErrors.length, 0, `Unexpected 5xx in wave: ${JSON.stringify(waveErrors)}`);

    const seatCounts = await pool.query<{
      held: string;
      booked: string;
      available: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'HELD')::text AS held,
         COUNT(*) FILTER (WHERE status = 'BOOKED')::text AS booked,
         COUNT(*) FILTER (WHERE status = 'AVAILABLE')::text AS available
       FROM seats`
    );
    const totalClaimed =
      parseInt(seatCounts.rows[0].held, 10) +
      parseInt(seatCounts.rows[0].booked, 10);
    assert.ok(totalClaimed <= 100, `OVERBOOKING! Claimed=${totalClaimed}`);
    assert.equal(
      totalClaimed,
      1 + waveWinners.length * 4,
      "Claimed seat count mismatch"
    );
    console.log(
      `  ✓ Zero overbooking: ${waveWinners.length} wave winners × 4 + 1 = ${totalClaimed}/100 held (${seatCounts.rows[0].available} left)`
    );

    // 6. Payment idempotency: simultaneous verify + webhook + duplicate verify on A1
    console.log("[5/8] Testing payment idempotency (concurrent verify + webhook)...");
    const simPay = await jsonReq("/api/payments/simulate", {
      method: "POST",
      cookie: winnerUser.cookie,
      body: { bookingId: winnerBooking.id, scenario: "SUCCESS" },
    });
    assert.equal(simPay.status, 200);
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: simPay.data.razorpay_payment_id,
            order_id: simPay.data.razorpay_order_id,
          },
        },
      },
    });
    const webhookSig = signWebhook(webhookBody);

    const [v1, v2, wh] = await Promise.all([
      jsonReq("/api/payments/verify", {
        method: "POST",
        cookie: winnerUser.cookie,
        body: {
          bookingId: winnerBooking.id,
          razorpay_order_id: simPay.data.razorpay_order_id,
          razorpay_payment_id: simPay.data.razorpay_payment_id,
          razorpay_signature: simPay.data.razorpay_signature,
        },
      }),
      jsonReq("/api/payments/verify", {
        method: "POST",
        cookie: winnerUser.cookie,
        body: {
          bookingId: winnerBooking.id,
          razorpay_order_id: simPay.data.razorpay_order_id,
          razorpay_payment_id: simPay.data.razorpay_payment_id,
          razorpay_signature: simPay.data.razorpay_signature,
        },
      }),
      fetch(`${BASE_URL}/api/webhooks/razorpay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Razorpay-Signature": webhookSig,
        },
        body: webhookBody,
      }).then(async (r) => ({ status: r.status, data: await r.json() })),
    ]);

    assert.equal(v1.status, 200);
    assert.equal(v2.status, 200);
    assert.equal(wh.status, 200);

    const a1Tickets = await pool.query<{
      id: string;
      qr_token: string;
      ticket_code: string;
    }>(`SELECT id, qr_token, ticket_code FROM tickets WHERE booking_id = $1`, [
      winnerBooking.id,
    ]);
    assert.equal(
      a1Tickets.rows.length,
      1,
      `Expected 1 ticket for A1, got ${a1Tickets.rows.length}`
    );
    const validQrToken = a1Tickets.rows[0].qr_token;
    console.log("  ✓ Idempotent confirmation: exactly 1 ticket minted across 3 concurrent calls");

    // 7. Failed payment keeps hold active
    console.log("[6/8] Testing failed payment retention + hold expiry + late-payment cases...");
    const sampleBooking = waveWinners[0].data.booking as {
      id: string;
      razorpayOrderId: string;
      seatLabels: string[];
    };
    const sampleWinnerUser = losers[waveResults.findIndex((r) => r.status === 201)];

    const failRes = await jsonReq("/api/payments/simulate", {
      method: "POST",
      cookie: sampleWinnerUser.cookie,
      body: { bookingId: sampleBooking.id, scenario: "FAIL" },
    });
    assert.equal(failRes.status, 200);
    const afterFail = await pool.query<{ status: string }>(
      `SELECT status FROM bookings WHERE id = $1`,
      [sampleBooking.id]
    );
    assert.equal(afterFail.rows[0].status, "PENDING", "Hold must remain active on payment failure");

    // Force expire all wave holds & sweep via cron endpoint
    const waveIds = waveWinners.map((w) => (w.data.booking as { id: string }).id);
    await pool.query(
      `UPDATE bookings SET expires_at = NOW() - INTERVAL '10 minutes' WHERE id = ANY($1::uuid[])`,
      [waveIds]
    );
    const cronRes = await jsonReq("/api/cron/expire-holds", {
      method: "POST",
      headers: CRON_SECRET ? { Authorization: `Bearer ${CRON_SECRET}` } : undefined,
      cookie: CRON_SECRET ? undefined : orgCookie,
    });
    assert.equal(cronRes.status, 200);
    assert.ok(
      Number(cronRes.data.expiredCount) >= waveIds.length,
      "Expected all expired wave holds to be reclaimed"
    );

    // Case A: Late payment recovery when original seats are still FREE
    const lateSimA = await jsonReq("/api/payments/simulate", {
      method: "POST",
      cookie: sampleWinnerUser.cookie,
      body: { bookingId: sampleBooking.id, scenario: "WEBHOOK_ONLY" },
    });
    assert.equal(lateSimA.status, 200);
    assert.equal(lateSimA.data.outcome, "LATE_PAYMENT_RECOVERED");

    // Case B: Late payment when original seats are TAKEN by someone else -> REFUND_REQUIRED -> REFUNDED
    const victimBooking = waveWinners[1].data.booking as {
      id: string;
      razorpayOrderId: string;
      seatLabels: string[];
    };
    const victimUserIdx = waveResults.findIndex(
      (r, idx) => r.status === 201 && idx > waveResults.findIndex((x) => x.status === 201)
    );
    const victimUser = losers[victimUserIdx];

    // New buyer grabs victim's exact released seat!
    const hijackUser = await registerUser(99);
    const hijackRes = await jsonReq("/api/bookings/reserve", {
      method: "POST",
      cookie: hijackUser.cookie,
      body: { seatLabels: [victimBooking.seatLabels[0]] },
    });
    assert.equal(hijackRes.status, 201);
    const hijackBooking = hijackRes.data.booking as { id: string };
    const hijackPay = await jsonReq("/api/payments/simulate", {
      method: "POST",
      cookie: hijackUser.cookie,
      body: { bookingId: hijackBooking.id, scenario: "WEBHOOK_ONLY" },
    });
    assert.equal(hijackPay.status, 200);

    // Now victim's late payment webhook arrives!
    const victimLate = await jsonReq("/api/payments/simulate", {
      method: "POST",
      cookie: victimUser.cookie,
      body: { bookingId: victimBooking.id, scenario: "WEBHOOK_ONLY" },
    });
    assert.equal(victimLate.status, 200);
    assert.equal(
      victimLate.data.outcome,
      "REFUND_REQUIRED",
      `Expected REFUND_REQUIRED, got ${victimLate.data.outcome}`
    );

    // Organizer processes refund
    const refundRes = await jsonReq("/api/organizer/refund", {
      method: "POST",
      cookie: orgCookie,
      body: { bookingId: victimBooking.id },
    });
    assert.equal(refundRes.status, 200);
    assert.equal((refundRes.data.booking as { status: string }).status, "REFUNDED");
    console.log("  ✓ Failed hold retained, sweep reclaimed, late recovery + REFUND_REQUIRED + refund passed");

    // 8. Tampered QR & Concurrent double-scan check-in
    console.log("[7/8] Testing tampered QR rejection & 10x concurrent double-scan check-in...");
    const tampered =
      validQrToken.slice(0, -1) + (validQrToken.endsWith("A") ? "B" : "A");
    const tamperRes = await jsonReq("/api/organizer/checkin", {
      method: "POST",
      cookie: orgCookie,
      body: { qrToken: tampered },
    });
    assert.equal(tamperRes.status, 400);
    assert.equal(tamperRes.data.outcome, "INVALID_SIGNATURE");

    const scanResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        jsonReq("/api/organizer/checkin", {
          method: "POST",
          cookie: orgCookie,
          body: { qrToken: validQrToken },
        })
      )
    );
    const granted = scanResults.filter(
      (r) => r.status === 200 && r.data.outcome === "GRANTED"
    );
    const dupes = scanResults.filter(
      (r) => r.status === 409 && r.data.outcome === "ALREADY_CHECKED_IN"
    );
    assert.equal(granted.length, 1, `Expected 1 GRANTED, got ${granted.length}`);
    assert.equal(dupes.length, 9, `Expected 9 ALREADY_CHECKED_IN, got ${dupes.length}`);
    console.log("  ✓ Tampered QR rejected (400), 10 concurrent scans -> 1 GRANTED, 9 ALREADY_CHECKED_IN");

    // 9. Clean up stress-test data so live DB starts crisp with 100 AVAILABLE seats
    console.log("[8/8] Cleaning up stress-test records & resetting 100 seats...");
    await pool.query("BEGIN");
    await pool.query(`DELETE FROM checkin_logs`);
    await pool.query(`DELETE FROM payment_events`);
    await pool.query(`DELETE FROM tickets`);
    await pool.query(
      `UPDATE seats SET status = 'AVAILABLE', booking_id = NULL, hold_expires_at = NULL, updated_at = NOW()`
    );
    await pool.query(`DELETE FROM bookings`);
    await pool.query(`DELETE FROM users WHERE email = ANY($1::text[])`, [
      createdEmails,
    ]);
    await pool.query("COMMIT");

    const finalCheck = await pool.query<{
      seats: string;
      avail: string;
      users: string;
    }>(
      `SELECT
         (SELECT COUNT(*)::text FROM seats) AS seats,
         (SELECT COUNT(*)::text FROM seats WHERE status = 'AVAILABLE') AS avail,
         (SELECT COUNT(*)::text FROM users) AS users`
    );
    console.log("  ✓ Cleanup complete:", finalCheck.rows[0]);
    console.log("\nALL VERIFICATION TESTS PASSED!\n");
  } catch (err) {
    await pool.query("ROLLBACK").catch(() => {});
    console.error("\nVERIFICATION FAILED:", err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

run();
