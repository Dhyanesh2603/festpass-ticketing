import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { getPool, isPgErrorCode, withTransaction } from "@/lib/db";
import {
  createPaymentOrder,
  getPaymentMode,
  getPublicRazorpayKeyId,
  issueRazorpayRefund,
  verifyPaymentSignature,
} from "@/lib/razorpay";
import {
  generateBookingRef,
  generateTicketCode,
  signTicketToken,
  verifyTicketToken,
} from "@/lib/tickets";
import type {
  BookingStatus,
  BookingView,
  CheckInOutcome,
  EventSnapshot,
  PaymentMode,
  SeatSection,
  SeatStatus,
  SeatView,
  TicketStatus,
  TicketView,
} from "@/lib/types";

export const DEFAULT_EVENT_ID = "aura-2026-headline";

export class BookingError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface BookingRow {
  id: string;
  booking_ref: string;
  event_id: string;
  user_id: string;
  seat_count: number;
  seat_labels: string[];
  amount_paise: number;
  currency: string;
  status: BookingStatus;
  expires_at: Date;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  razorpay_signature: string | null;
  payment_mode: PaymentMode;
  payment_verified_via: string | null;
  failure_reason: string | null;
  refund_id: string | null;
  refund_reason: string | null;
  refunded_at: Date | null;
  confirmed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  user_name?: string;
  user_email?: string;
  user_college_id?: string | null;
}

interface TicketRow {
  id: string;
  ticket_code: string;
  booking_id: string;
  booking_ref?: string;
  seat_label: string;
  qr_token: string;
  status: TicketStatus;
  checked_in_at: Date | null;
  created_at: Date;
  attendee_name?: string;
  attendee_email?: string;
  event_title?: string;
  event_venue?: string;
  event_date?: Date;
  doors_open?: Date;
}

function mapBookingRow(row: BookingRow): BookingView {
  return {
    id: row.id,
    bookingRef: row.booking_ref,
    eventId: row.event_id,
    userId: row.user_id,
    seatCount: row.seat_count,
    seatLabels: row.seat_labels,
    amountPaise: row.amount_paise,
    currency: row.currency,
    status: row.status,
    expiresAt: row.expires_at.toISOString(),
    razorpayOrderId: row.razorpay_order_id,
    razorpayPaymentId: row.razorpay_payment_id,
    paymentMode: row.payment_mode,
    paymentVerifiedVia: row.payment_verified_via,
    failureReason: row.failure_reason,
    refundId: row.refund_id,
    refundReason: row.refund_reason,
    refundedAt: row.refunded_at ? row.refunded_at.toISOString() : null,
    confirmedAt: row.confirmed_at ? row.confirmed_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    userName: row.user_name,
    userEmail: row.user_email,
    userCollegeId: row.user_college_id,
  };
}

function mapTicketRow(row: TicketRow): TicketView {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    bookingId: row.booking_id,
    bookingRef: row.booking_ref || "",
    seatLabel: row.seat_label,
    qrToken: row.qr_token,
    status: row.status,
    checkedInAt: row.checked_in_at ? row.checked_in_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    attendeeName: row.attendee_name,
    attendeeEmail: row.attendee_email,
    eventTitle: row.event_title,
    eventVenue: row.event_venue,
    eventDate: row.event_date ? row.event_date.toISOString() : undefined,
    doorsOpen: row.doors_open ? row.doors_open.toISOString() : undefined,
  };
}

async function logPaymentEvent(
  client: PoolClient,
  params: {
    bookingId: string | null;
    razorpayOrderId?: string | null;
    razorpayPaymentId?: string | null;
    eventType: string;
    source: string;
    payload?: Record<string, unknown>;
  }
): Promise<void> {
  await client.query(
    `
    INSERT INTO payment_events (
      booking_id, razorpay_order_id, razorpay_payment_id, event_type, source, payload
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)
    `,
    [
      params.bookingId,
      params.razorpayOrderId ?? null,
      params.razorpayPaymentId ?? null,
      params.eventType,
      params.source,
      JSON.stringify(params.payload ?? {}),
    ]
  );
}

/**
 * Atomically expires abandoned PENDING bookings whose 5-minute window has elapsed
 * and returns their HELD seats to AVAILABLE. Uses SKIP LOCKED so concurrent callers
 * never block each other or double-expire the same hold.
 */
export async function reclaimExpiredHolds(
  client: PoolClient,
  eventId = DEFAULT_EVENT_ID
): Promise<number> {
  const expiredBookings = await client.query<{
    id: string;
    booking_ref: string;
    razorpay_order_id: string | null;
    seat_labels: string[];
  }>(
    `
    SELECT id, booking_ref, razorpay_order_id, seat_labels
    FROM bookings
    WHERE event_id = $1
      AND status = 'PENDING'
      AND expires_at <= NOW()
    ORDER BY id ASC
    FOR UPDATE SKIP LOCKED
    `,
    [eventId]
  );

  if (expiredBookings.rows.length > 0) {
    const expiredIds = expiredBookings.rows.map((b) => b.id);

    await client.query(
      `
      UPDATE bookings
      SET status = 'EXPIRED',
          failure_reason = COALESCE(failure_reason, 'Hold expired after 5-minute checkout window.'),
          updated_at = NOW()
      WHERE id = ANY($1::uuid[])
      `,
      [expiredIds]
    );

    await client.query(
      `
      UPDATE seats
      SET status = 'AVAILABLE',
          booking_id = NULL,
          hold_expires_at = NULL,
          updated_at = NOW()
      WHERE booking_id = ANY($1::uuid[])
        AND status = 'HELD'
      `,
      [expiredIds]
    );

    for (const row of expiredBookings.rows) {
      await logPaymentEvent(client, {
        bookingId: row.id,
        razorpayOrderId: row.razorpay_order_id,
        eventType: "HOLD_EXPIRED",
        source: "HOLD_RECLAIMER",
        payload: { bookingRef: row.booking_ref, seatLabels: row.seat_labels },
      });
    }
  }

  // Defensive cleanup: release any stray HELD seat whose hold_expires_at elapsed
  await client.query(
    `
    UPDATE seats
    SET status = 'AVAILABLE',
        booking_id = NULL,
        hold_expires_at = NULL,
        updated_at = NOW()
    WHERE event_id = $1
      AND status = 'HELD'
      AND hold_expires_at <= NOW()
    `,
    [eventId]
  );

  return expiredBookings.rows.length;
}

export async function runHoldSweep(): Promise<number> {
  return withTransaction((client) => reclaimExpiredHolds(client, DEFAULT_EVENT_ID));
}

export async function getEventAndSeats(
  userId?: string | null,
  eventId = DEFAULT_EVENT_ID
): Promise<EventSnapshot> {
  return withTransaction(async (client) => {
    await reclaimExpiredHolds(client, eventId);

    const eventRes = await client.query<{
      id: string;
      title: string;
      subtitle: string;
      description: string;
      venue: string;
      event_date: Date;
      doors_open: Date;
      total_capacity: number;
      ticket_price_paise: number;
      hold_duration_seconds: number;
      max_seats_per_user: number;
      status: string;
    }>(`SELECT * FROM events WHERE id = $1 LIMIT 1`, [eventId]);

    const ev = eventRes.rows[0];
    if (!ev) {
      throw new BookingError(404, "EVENT_NOT_FOUND", "Event not found.");
    }

    const seatsRes = await client.query<{
      id: number;
      seat_label: string;
      row_label: string;
      seat_number: number;
      section: SeatSection;
      status: SeatStatus;
      hold_expires_at: Date | null;
      booking_id: string | null;
      holder_user_id: string | null;
    }>(
      `
      SELECT s.id, s.seat_label, s.row_label, s.seat_number, s.section,
             s.status, s.hold_expires_at, s.booking_id, b.user_id AS holder_user_id
      FROM seats s
      LEFT JOIN bookings b ON b.id = s.booking_id
      WHERE s.event_id = $1
      ORDER BY s.id ASC
      `,
      [eventId]
    );

    let available = 0;
    let held = 0;
    let booked = 0;

    const seats: SeatView[] = seatsRes.rows.map((row) => {
      if (row.status === "AVAILABLE") available++;
      else if (row.status === "HELD") held++;
      else booked++;

      return {
        id: row.id,
        seatLabel: row.seat_label,
        rowLabel: row.row_label,
        seatNumber: row.seat_number,
        section: row.section,
        status: row.status,
        holdExpiresAt: row.hold_expires_at
          ? row.hold_expires_at.toISOString()
          : null,
        isMine: Boolean(userId && row.holder_user_id === userId),
      };
    });

    let activeBooking: EventSnapshot["activeBooking"] = null;
    if (userId) {
      const pendingRes = await client.query<{
        id: string;
        booking_ref: string;
        seat_labels: string[];
        amount_paise: number;
        expires_at: Date;
        razorpay_order_id: string | null;
      }>(
        `
        SELECT id, booking_ref, seat_labels, amount_paise, expires_at, razorpay_order_id
        FROM bookings
        WHERE event_id = $1 AND user_id = $2 AND status = 'PENDING' AND expires_at > NOW()
        LIMIT 1
        `,
        [eventId, userId]
      );
      if (pendingRes.rows[0]) {
        const p = pendingRes.rows[0];
        activeBooking = {
          id: p.id,
          bookingRef: p.booking_ref,
          seatLabels: p.seat_labels,
          amountPaise: p.amount_paise,
          expiresAt: p.expires_at.toISOString(),
          razorpayOrderId: p.razorpay_order_id,
        };
      }
    }

    return {
      event: {
        id: ev.id,
        title: ev.title,
        subtitle: ev.subtitle,
        description: ev.description,
        venue: ev.venue,
        eventDate: ev.event_date.toISOString(),
        doorsOpen: ev.doors_open.toISOString(),
        totalCapacity: ev.total_capacity,
        ticketPricePaise: ev.ticket_price_paise,
        holdDurationSeconds: ev.hold_duration_seconds,
        maxSeatsPerUser: ev.max_seats_per_user,
        status: available === 0 ? "SOLD_OUT" : ev.status,
      },
      seats,
      counts: {
        total: seats.length,
        available,
        held,
        booked,
      },
      paymentMode: getPaymentMode(),
      razorpayKeyId: getPublicRazorpayKeyId(),
      serverTime: new Date().toISOString(),
      activeBooking,
    };
  });
}

export async function reserveSeats(params: {
  userId: string;
  seatLabels?: string[];
  quantity?: number;
  idempotencyKey?: string;
  eventId?: string;
}): Promise<{ booking: BookingView; replayed: boolean }> {
  const eventId = params.eventId || DEFAULT_EVENT_ID;
  const cleanedLabels = params.seatLabels
    ? [...new Set(params.seatLabels.map((s) => s.trim().toUpperCase()))].sort()
    : undefined;

  if ((!cleanedLabels || cleanedLabels.length === 0) && !params.quantity) {
    throw new BookingError(
      400,
      "INVALID_SELECTION",
      "Please select at least one seat or specify a quantity."
    );
  }

  const requestedCount = cleanedLabels ? cleanedLabels.length : params.quantity!;
  const paymentMode = getPaymentMode();

  // Phase 1: Atomically lock seats and insert PENDING booking (no external HTTP calls inside DB lock)
  const phase1 = await withTransaction(async (client) => {
    if (params.idempotencyKey) {
      const existing = await client.query<BookingRow>(
        `SELECT * FROM bookings WHERE idempotency_key = $1 AND user_id = $2 LIMIT 1`,
        [params.idempotencyKey, params.userId]
      );
      if (existing.rows[0]) {
        return { booking: existing.rows[0], replayed: true };
      }
    }

    await reclaimExpiredHolds(client, eventId);

    const eventRes = await client.query<{
      id: string;
      ticket_price_paise: number;
      hold_duration_seconds: number;
      max_seats_per_user: number;
    }>(`SELECT * FROM events WHERE id = $1 LIMIT 1`, [eventId]);
    const ev = eventRes.rows[0];
    if (!ev) {
      throw new BookingError(404, "EVENT_NOT_FOUND", "Event not found.");
    }

    if (requestedCount < 1 || requestedCount > ev.max_seats_per_user) {
      throw new BookingError(
        400,
        "INVALID_SEAT_COUNT",
        `You can reserve between 1 and ${ev.max_seats_per_user} seats per attendee.`
      );
    }

    // Enforce max one active PENDING booking per user
    const existingPending = await client.query<{ id: string; booking_ref: string }>(
      `
      SELECT id, booking_ref
      FROM bookings
      WHERE event_id = $1 AND user_id = $2 AND status = 'PENDING' AND expires_at > NOW()
      LIMIT 1
      `,
      [eventId, params.userId]
    );
    if (existingPending.rows[0]) {
      throw new BookingError(
        409,
        "ACTIVE_HOLD_EXISTS",
        "You already have an active seat hold. Complete or release it before starting another booking.",
        { bookingId: existingPending.rows[0].id }
      );
    }

    // Enforce lifetime ticket limit per user (prevents scalping)
    const ownedSeatsRes = await client.query<{ count: string }>(
      `
      SELECT COALESCE(SUM(seat_count), 0)::text AS count
      FROM bookings
      WHERE event_id = $1 AND user_id = $2 AND status = 'CONFIRMED'
      `,
      [eventId, params.userId]
    );
    const alreadyOwned = parseInt(ownedSeatsRes.rows[0]?.count || "0", 10);
    if (alreadyOwned + requestedCount > ev.max_seats_per_user) {
      throw new BookingError(
        400,
        "USER_LIMIT_EXCEEDED",
        `Each attendee can hold up to ${ev.max_seats_per_user} seats total. You already have ${alreadyOwned} confirmed seat(s).`
      );
    }

    let lockedSeats: { id: number; seat_label: string; status: SeatStatus }[];

    if (cleanedLabels && cleanedLabels.length > 0) {
      // Lock requested seats in strictly ascending id order to eliminate deadlocks
      const res = await client.query<{
        id: number;
        seat_label: string;
        status: SeatStatus;
      }>(
        `
        SELECT id, seat_label, status
        FROM seats
        WHERE event_id = $1 AND seat_label = ANY($2::text[])
        ORDER BY id ASC
        FOR UPDATE
        `,
        [eventId, cleanedLabels]
      );

      if (res.rows.length !== cleanedLabels.length) {
        throw new BookingError(
          400,
          "INVALID_SEAT_LABEL",
          "One or more selected seats do not exist."
        );
      }

      const unavailable = res.rows
        .filter((s) => s.status !== "AVAILABLE")
        .map((s) => s.seat_label);

      if (unavailable.length > 0) {
        throw new BookingError(
          409,
          "SEAT_UNAVAILABLE",
          `Seat(s) ${unavailable.join(", ")} were just held or booked by another attendee.`,
          { unavailableSeats: unavailable }
        );
      }

      lockedSeats = res.rows;
    } else {
      // Auto-pick best available seats using SKIP LOCKED so concurrent waves divide cleanly
      const res = await client.query<{
        id: number;
        seat_label: string;
        status: SeatStatus;
      }>(
        `
        SELECT id, seat_label, status
        FROM seats
        WHERE event_id = $1 AND status = 'AVAILABLE'
        ORDER BY id ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED
        `,
        [eventId, requestedCount]
      );

      if (res.rows.length < requestedCount) {
        throw new BookingError(
          409,
          "INSUFFICIENT_SEATS",
          res.rows.length === 0
            ? "Sorry, all seats are currently held or sold out."
            : `Only ${res.rows.length} seat(s) are currently available.`,
          { availableCount: res.rows.length }
        );
      }
      lockedSeats = res.rows;
    }

    const seatIds = lockedSeats.map((s) => s.id);
    const seatLabelsFinal = lockedSeats.map((s) => s.seat_label);
    const amountPaise = seatIds.length * ev.ticket_price_paise;
    const bookingRef = generateBookingRef();
    const idempotencyKey =
      params.idempotencyKey || `idem_${crypto.randomBytes(12).toString("hex")}`;

    let inserted: BookingRow;
    try {
      const insertRes = await client.query<BookingRow>(
        `
        INSERT INTO bookings (
          booking_ref, event_id, user_id, seat_count, seat_labels,
          amount_paise, currency, status, expires_at, payment_mode, idempotency_key
        )
        VALUES (
          $1, $2, $3, $4, $5::text[],
          $6, 'INR', 'PENDING', NOW() + make_interval(secs => $7), $8, $9
        )
        RETURNING *
        `,
        [
          bookingRef,
          eventId,
          params.userId,
          seatIds.length,
          seatLabelsFinal,
          amountPaise,
          ev.hold_duration_seconds,
          paymentMode,
          idempotencyKey,
        ]
      );
      inserted = insertRes.rows[0];
    } catch (err) {
      if (isPgErrorCode(err, "23505")) {
        throw new BookingError(
          409,
          "ACTIVE_HOLD_EXISTS",
          "You already have an active seat hold or duplicate reservation request."
        );
      }
      throw err;
    }

    await client.query(
      `
      UPDATE seats
      SET status = 'HELD',
          booking_id = $1,
          hold_expires_at = $2,
          updated_at = NOW()
      WHERE id = ANY($3::int[])
      `,
      [inserted.id, inserted.expires_at, seatIds]
    );

    await logPaymentEvent(client, {
      bookingId: inserted.id,
      eventType: "SEATS_HELD",
      source: "RESERVE_API",
      payload: {
        bookingRef: inserted.booking_ref,
        seatLabels: seatLabelsFinal,
        amountPaise,
        expiresAt: inserted.expires_at.toISOString(),
      },
    });

    return { booking: inserted, replayed: false };
  });

  if (phase1.replayed) {
    return { booking: mapBookingRow(phase1.booking), replayed: true };
  }

  // Phase 2: Create Razorpay Order OUTSIDE the row-lock transaction to avoid holding locks over HTTP
  try {
    const order = await createPaymentOrder({
      amountPaise: phase1.booking.amount_paise,
      receipt: phase1.booking.booking_ref,
      notes: {
        booking_id: phase1.booking.id,
        booking_ref: phase1.booking.booking_ref,
        seats: phase1.booking.seat_labels.join(","),
      },
    });

    const updated = await withTransaction(async (client) => {
      const res = await client.query<BookingRow>(
        `
        UPDATE bookings
        SET razorpay_order_id = $2,
            payment_mode = $3,
            updated_at = NOW()
        WHERE id = $1
        RETURNING *
        `,
        [phase1.booking.id, order.orderId, order.mode]
      );
      await logPaymentEvent(client, {
        bookingId: phase1.booking.id,
        razorpayOrderId: order.orderId,
        eventType: "ORDER_CREATED",
        source: order.mode,
        payload: {
          amountPaise: phase1.booking.amount_paise,
          currency: order.currency,
        },
      });
      return res.rows[0];
    });

    return { booking: mapBookingRow(updated), replayed: false };
  } catch (orderErr) {
    // Compensate immediately: release seats so failed gateway call never traps inventory
    await withTransaction(async (client) => {
      await client.query(
        `
        UPDATE bookings
        SET status = 'FAILED',
            failure_reason = $2,
            updated_at = NOW()
        WHERE id = $1 AND status = 'PENDING'
        `,
        [
          phase1.booking.id,
          orderErr instanceof Error
            ? orderErr.message
            : "Failed to initialize payment order.",
        ]
      );
      await client.query(
        `
        UPDATE seats
        SET status = 'AVAILABLE',
            booking_id = NULL,
            hold_expires_at = NULL,
            updated_at = NOW()
        WHERE booking_id = $1 AND status = 'HELD'
        `,
        [phase1.booking.id]
      );
      await logPaymentEvent(client, {
        bookingId: phase1.booking.id,
        eventType: "ORDER_CREATION_FAILED",
        source: "RESERVE_API",
        payload: {
          error:
            orderErr instanceof Error ? orderErr.message : String(orderErr),
        },
      });
    });

    throw new BookingError(
      502,
      "PAYMENT_ORDER_FAILED",
      "Could not initialize the payment order. Your selected seats have been released; please try again."
    );
  }
}

export async function getBookingById(
  bookingId: string,
  requesterId: string,
  isOrganizer: boolean
): Promise<{ booking: BookingView; serverTime: string }> {
  return withTransaction(async (client) => {
    await reclaimExpiredHolds(client, DEFAULT_EVENT_ID);

    const res = await client.query<BookingRow>(
      `
      SELECT b.*, u.name AS user_name, u.email AS user_email, u.college_id AS user_college_id
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      WHERE b.id = $1
      LIMIT 1
      `,
      [bookingId]
    );
    const row = res.rows[0];
    if (!row) {
      throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    if (!isOrganizer && row.user_id !== requesterId) {
      throw new BookingError(
        403,
        "FORBIDDEN",
        "You do not have access to this booking."
      );
    }

    const ticketsRes = await client.query<TicketRow>(
      `
      SELECT t.*, b.booking_ref, e.title AS event_title, e.venue AS event_venue,
             e.event_date, e.doors_open
      FROM tickets t
      JOIN bookings b ON b.id = t.booking_id
      JOIN events e ON e.id = t.event_id
      WHERE t.booking_id = $1
      ORDER BY t.seat_label ASC
      `,
      [bookingId]
    );

    const booking = mapBookingRow(row);
    booking.tickets = ticketsRes.rows.map(mapTicketRow);

    return { booking, serverTime: new Date().toISOString() };
  });
}

export async function getUserBookings(userId: string): Promise<BookingView[]> {
  return withTransaction(async (client) => {
    await reclaimExpiredHolds(client, DEFAULT_EVENT_ID);

    const bookingsRes = await client.query<BookingRow>(
      `
      SELECT *
      FROM bookings
      WHERE user_id = $1
      ORDER BY created_at DESC
      `,
      [userId]
    );

    if (bookingsRes.rows.length === 0) return [];

    const bookingIds = bookingsRes.rows.map((b) => b.id);
    const ticketsRes = await client.query<TicketRow>(
      `
      SELECT t.*, b.booking_ref, e.title AS event_title, e.venue AS event_venue,
             e.event_date, e.doors_open, u.name AS attendee_name, u.email AS attendee_email
      FROM tickets t
      JOIN bookings b ON b.id = t.booking_id
      JOIN events e ON e.id = t.event_id
      JOIN users u ON u.id = t.user_id
      WHERE t.booking_id = ANY($1::uuid[])
      ORDER BY t.seat_label ASC
      `,
      [bookingIds]
    );

    const ticketMap = new Map<string, TicketView[]>();
    for (const row of ticketsRes.rows) {
      const list = ticketMap.get(row.booking_id) || [];
      list.push(mapTicketRow(row));
      ticketMap.set(row.booking_id, list);
    }

    return bookingsRes.rows.map((b) => ({
      ...mapBookingRow(b),
      tickets: ticketMap.get(b.id) || [],
    }));
  });
}

export async function cancelPendingBooking(
  bookingId: string,
  userId: string
): Promise<BookingView> {
  return withTransaction(async (client) => {
    const res = await client.query<BookingRow>(
      `SELECT * FROM bookings WHERE id = $1 FOR UPDATE`,
      [bookingId]
    );
    const booking = res.rows[0];
    if (!booking) {
      throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    if (booking.user_id !== userId) {
      throw new BookingError(403, "FORBIDDEN", "Not your booking.");
    }
    if (booking.status !== "PENDING") {
      throw new BookingError(
        409,
        "CANNOT_CANCEL",
        `Cannot cancel a booking in status ${booking.status}.`
      );
    }

    const updated = await client.query<BookingRow>(
      `
      UPDATE bookings
      SET status = 'CANCELLED',
          failure_reason = 'Cancelled by attendee before payment.',
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [bookingId]
    );

    await client.query(
      `
      UPDATE seats
      SET status = 'AVAILABLE',
          booking_id = NULL,
          hold_expires_at = NULL,
          updated_at = NOW()
      WHERE booking_id = $1 AND status = 'HELD'
      `,
      [bookingId]
    );

    await logPaymentEvent(client, {
      bookingId,
      razorpayOrderId: booking.razorpay_order_id,
      eventType: "HOLD_CANCELLED",
      source: "USER_CANCEL",
      payload: { seatLabels: booking.seat_labels },
    });

    return mapBookingRow(updated.rows[0]);
  });
}

async function mintTicketsForBooking(
  client: PoolClient,
  booking: BookingRow,
  seats: { id: number; seat_label: string }[]
): Promise<TicketView[]> {
  const minted: TicketView[] = [];
  for (const seat of seats) {
    const ticketId = crypto.randomUUID();
    const ticketCode = generateTicketCode(seat.seat_label);
    const qrToken = signTicketToken(ticketId);

    const res = await client.query<TicketRow>(
      `
      INSERT INTO tickets (
        id, ticket_code, booking_id, event_id, user_id, seat_id, seat_label, qr_token, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'VALID')
      RETURNING *
      `,
      [
        ticketId,
        ticketCode,
        booking.id,
        booking.event_id,
        booking.user_id,
        seat.id,
        seat.seat_label,
        qrToken,
      ]
    );
    minted.push({
      ...mapTicketRow(res.rows[0]),
      bookingRef: booking.booking_ref,
    });
  }
  return minted;
}

export async function confirmBookingPayment(params: {
  bookingId?: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string;
  source: string;
  skipSignatureCheck?: boolean;
  requesterId?: string;
  rawPayload?: Record<string, unknown>;
}): Promise<{
  outcome:
    | "CONFIRMED"
    | "ALREADY_CONFIRMED"
    | "LATE_PAYMENT_RECOVERED"
    | "REFUND_REQUIRED"
    | "REFUNDED";
  booking: BookingView;
  tickets: TicketView[];
  message: string;
}> {
  return withTransaction(async (client) => {
    const res = await client.query<BookingRow>(
      `SELECT * FROM bookings WHERE razorpay_order_id = $1 FOR UPDATE`,
      [params.razorpayOrderId]
    );
    const booking = res.rows[0];
    if (!booking) {
      throw new BookingError(
        404,
        "ORDER_NOT_FOUND",
        "No booking matches this payment order."
      );
    }

    if (params.bookingId && booking.id !== params.bookingId) {
      throw new BookingError(
        400,
        "ORDER_MISMATCH",
        "Order ID does not belong to the requested booking."
      );
    }

    if (params.requesterId && booking.user_id !== params.requesterId) {
      throw new BookingError(
        403,
        "FORBIDDEN",
        "You are not authorized to verify this booking."
      );
    }

    if (!params.skipSignatureCheck) {
      if (!params.razorpaySignature) {
        await logPaymentEvent(client, {
          bookingId: booking.id,
          razorpayOrderId: params.razorpayOrderId,
          razorpayPaymentId: params.razorpayPaymentId,
          eventType: "SIGNATURE_MISSING",
          source: params.source,
        });
        throw new BookingError(
          400,
          "INVALID_SIGNATURE",
          "Missing payment signature."
        );
      }

      const valid = verifyPaymentSignature({
        orderId: params.razorpayOrderId,
        paymentId: params.razorpayPaymentId,
        signature: params.razorpaySignature,
        mode: booking.payment_mode,
      });

      if (!valid) {
        await logPaymentEvent(client, {
          bookingId: booking.id,
          razorpayOrderId: params.razorpayOrderId,
          razorpayPaymentId: params.razorpayPaymentId,
          eventType: "SIGNATURE_INVALID",
          source: params.source,
        });
        throw new BookingError(
          400,
          "INVALID_SIGNATURE",
          "Payment signature verification failed."
        );
      }
    }

    // Idempotency: if already confirmed, return existing tickets without double-minting
    if (booking.status === "CONFIRMED") {
      const ticketsRes = await client.query<TicketRow>(
        `SELECT t.*, b.booking_ref FROM tickets t JOIN bookings b ON b.id = t.booking_id WHERE t.booking_id = $1 ORDER BY t.seat_label ASC`,
        [booking.id]
      );
      await logPaymentEvent(client, {
        bookingId: booking.id,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        eventType: "DUPLICATE_IGNORED",
        source: params.source,
        payload: { existingPaymentId: booking.razorpay_payment_id },
      });
      return {
        outcome: "ALREADY_CONFIRMED",
        booking: mapBookingRow(booking),
        tickets: ticketsRes.rows.map(mapTicketRow),
        message: "Payment already verified and tickets generated.",
      };
    }

    if (
      booking.status === "REFUND_REQUIRED" ||
      booking.status === "REFUNDED"
    ) {
      await logPaymentEvent(client, {
        bookingId: booking.id,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        eventType: "DUPLICATE_IGNORED",
        source: params.source,
        payload: { status: booking.status },
      });
      return {
        outcome: booking.status,
        booking: mapBookingRow(booking),
        tickets: [],
        message:
          booking.status === "REFUNDED"
            ? "This late payment has already been refunded."
            : "This late payment is flagged for refund because the seats were already reassigned.",
      };
    }

    // Ensure paymentId isn't replayed onto a different booking
    const dupPayment = await client.query<{ id: string }>(
      `SELECT id FROM bookings WHERE razorpay_payment_id = $1 AND id <> $2 LIMIT 1`,
      [params.razorpayPaymentId, booking.id]
    );
    if (dupPayment.rows[0]) {
      await logPaymentEvent(client, {
        bookingId: booking.id,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        eventType: "PAYMENT_ID_REPLAY_BLOCKED",
        source: params.source,
      });
      throw new BookingError(
        409,
        "PAYMENT_ID_ALREADY_USED",
        "This payment ID has already been applied to another booking."
      );
    }

    // Lock the requested physical seats in ascending ID order
    const targetSeatsRes = await client.query<{
      id: number;
      seat_label: string;
      status: SeatStatus;
      booking_id: string | null;
    }>(
      `
      SELECT id, seat_label, status, booking_id
      FROM seats
      WHERE event_id = $1 AND seat_label = ANY($2::text[])
      ORDER BY id ASC
      FOR UPDATE
      `,
      [booking.event_id, booking.seat_labels]
    );

    const allHeldByThisBooking =
      targetSeatsRes.rows.length === booking.seat_count &&
      targetSeatsRes.rows.every(
        (s) => s.status === "HELD" && s.booking_id === booking.id
      );

    const allStillAvailable =
      targetSeatsRes.rows.length === booking.seat_count &&
      targetSeatsRes.rows.every((s) => s.status === "AVAILABLE");

    if (allHeldByThisBooking || allStillAvailable) {
      const isLateRecovery =
        booking.status !== "PENDING" || allStillAvailable;
      const seatIds = targetSeatsRes.rows.map((s) => s.id);

      await client.query(
        `
        UPDATE seats
        SET status = 'BOOKED',
            booking_id = $1,
            hold_expires_at = NULL,
            updated_at = NOW()
        WHERE id = ANY($2::int[])
        `,
        [booking.id, seatIds]
      );

      const updatedRes = await client.query<BookingRow>(
        `
        UPDATE bookings
        SET status = 'CONFIRMED',
            razorpay_payment_id = $2,
            razorpay_signature = COALESCE($3, razorpay_signature),
            payment_verified_via = $4,
            confirmed_at = NOW(),
            failure_reason = NULL,
            updated_at = NOW()
        WHERE id = $1
        RETURNING *
        `,
        [
          booking.id,
          params.razorpayPaymentId,
          params.razorpaySignature ?? null,
          params.source,
        ]
      );
      const updatedBooking = updatedRes.rows[0];
      const tickets = await mintTicketsForBooking(
        client,
        updatedBooking,
        targetSeatsRes.rows
      );

      await logPaymentEvent(client, {
        bookingId: booking.id,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        eventType: isLateRecovery
          ? "LATE_PAYMENT_RECOVERED"
          : "PAYMENT_CAPTURED",
        source: params.source,
        payload: {
          seatLabels: booking.seat_labels,
          ticketCodes: tickets.map((t) => t.ticketCode),
          rawPayload: params.rawPayload ?? null,
        },
      });

      return {
        outcome: isLateRecovery ? "LATE_PAYMENT_RECOVERED" : "CONFIRMED",
        booking: mapBookingRow(updatedBooking),
        tickets,
        message: isLateRecovery
          ? "Late payment received after hold expiry — seats were still free, so your booking has been recovered and confirmed."
          : "Payment verified! Your unique QR tickets are ready.",
      };
    }

    // Overbooking protection: seats were already claimed by someone else after hold expiry!
    const reason =
      "Payment succeeded after the 5-minute hold expired, and the reserved seat(s) were already claimed by another attendee. Refund required — no overbooking occurred.";

    const flaggedRes = await client.query<BookingRow>(
      `
      UPDATE bookings
      SET status = 'REFUND_REQUIRED',
          razorpay_payment_id = $2,
          razorpay_signature = COALESCE($3, razorpay_signature),
          payment_verified_via = $4,
          refund_reason = $5,
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [
        booking.id,
        params.razorpayPaymentId,
        params.razorpaySignature ?? null,
        params.source,
        reason,
      ]
    );

    await logPaymentEvent(client, {
      bookingId: booking.id,
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
      eventType: "LATE_PAYMENT_REFUND_REQUIRED",
      source: params.source,
      payload: {
        requestedSeats: booking.seat_labels,
        conflictingSeats: targetSeatsRes.rows
          .filter((s) => s.status !== "AVAILABLE" && s.booking_id !== booking.id)
          .map((s) => ({ label: s.seat_label, status: s.status })),
      },
    });

    return {
      outcome: "REFUND_REQUIRED",
      booking: mapBookingRow(flaggedRes.rows[0]),
      tickets: [],
      message: reason,
    };
  });
}

export async function recordPaymentFailure(params: {
  bookingId?: string;
  razorpayOrderId?: string;
  reason: string;
  source: string;
  requesterId?: string;
  razorpayPaymentId?: string;
}): Promise<void> {
  await withTransaction(async (client) => {
    const res = params.bookingId
      ? await client.query<BookingRow>(
          `SELECT * FROM bookings WHERE id = $1 FOR UPDATE`,
          [params.bookingId]
        )
      : params.razorpayOrderId
        ? await client.query<BookingRow>(
            `SELECT * FROM bookings WHERE razorpay_order_id = $1 FOR UPDATE`,
            [params.razorpayOrderId]
          )
        : null;

    const booking = res?.rows[0];
    if (!booking) return;
    if (params.requesterId && booking.user_id !== params.requesterId) {
      throw new BookingError(403, "FORBIDDEN", "Not your booking.");
    }

    // Keep the hold active until expires_at so the attendee can retry payment!
    await client.query(
      `
      UPDATE bookings
      SET failure_reason = $2,
          updated_at = NOW()
      WHERE id = $1 AND status = 'PENDING'
      `,
      [booking.id, params.reason]
    );

    await logPaymentEvent(client, {
      bookingId: booking.id,
      razorpayOrderId: booking.razorpay_order_id,
      razorpayPaymentId: params.razorpayPaymentId ?? null,
      eventType: "PAYMENT_FAILED",
      source: params.source,
      payload: { reason: params.reason },
    });
  });
}

export async function processRefundForBooking(params: {
  bookingId: string;
  organizerId: string;
}): Promise<BookingView> {
  // Fetch booking outside lock before hitting Razorpay refund API
  const pool = getPool();
  const initialRes = await pool.query<BookingRow>(
    `SELECT * FROM bookings WHERE id = $1 LIMIT 1`,
    [params.bookingId]
  );
  const initial = initialRes.rows[0];
  if (!initial) {
    throw new BookingError(404, "BOOKING_NOT_FOUND", "Booking not found.");
  }
  if (initial.status !== "REFUND_REQUIRED") {
    throw new BookingError(
      409,
      "NOT_REFUNDABLE",
      `Booking status is ${initial.status}. Only REFUND_REQUIRED bookings can be refunded here.`
    );
  }
  if (!initial.razorpay_payment_id) {
    throw new BookingError(
      400,
      "MISSING_PAYMENT_ID",
      "No captured payment ID is recorded for this booking."
    );
  }

  const refundResult = await issueRazorpayRefund({
    paymentId: initial.razorpay_payment_id,
    amountPaise: initial.amount_paise,
    mode: initial.payment_mode,
    notes: {
      booking_ref: initial.booking_ref,
      reason: "Late payment after hold expiry — seats unavailable",
    },
  });

  return withTransaction(async (client) => {
    const res = await client.query<BookingRow>(
      `
      UPDATE bookings
      SET status = 'REFUNDED',
          refund_id = $2,
          refunded_at = NOW(),
          updated_at = NOW()
      WHERE id = $1 AND status = 'REFUND_REQUIRED'
      RETURNING *
      `,
      [params.bookingId, refundResult.refundId]
    );
    const updated = res.rows[0];
    if (!updated) {
      throw new BookingError(
        409,
        "REFUND_RACE",
        "Booking refund state changed concurrently."
      );
    }

    await logPaymentEvent(client, {
      bookingId: updated.id,
      razorpayOrderId: updated.razorpay_order_id,
      razorpayPaymentId: updated.razorpay_payment_id,
      eventType: "REFUND_PROCESSED",
      source: refundResult.simulated ? "SIMULATOR_REFUND" : "RAZORPAY_REFUND",
      payload: {
        refundId: refundResult.refundId,
        amountPaise: updated.amount_paise,
        organizerId: params.organizerId,
      },
    });

    return mapBookingRow(updated);
  });
}

async function logCheckIn(
  client: PoolClient,
  params: {
    ticketId: string | null;
    ticketCode: string | null;
    rawInput: string;
    organizerId: string;
    outcome: CheckInOutcome;
    message: string;
  }
): Promise<void> {
  await client.query(
    `
    INSERT INTO checkin_logs (
      ticket_id, ticket_code, raw_input_preview, organizer_id, outcome, message
    ) VALUES ($1, $2, $3, $4, $5, $6)
    `,
    [
      params.ticketId,
      params.ticketCode,
      params.rawInput.slice(0, 64),
      params.organizerId,
      params.outcome,
      params.message,
    ]
  );
}

export async function validateAndCheckIn(params: {
  qrToken?: string;
  ticketCode?: string;
  organizerId: string;
  eventId?: string;
}): Promise<{
  status: number;
  outcome: CheckInOutcome;
  message: string;
  ticket?: TicketView;
}> {
  const eventId = params.eventId || DEFAULT_EVENT_ID;
  const rawInput = (params.qrToken || params.ticketCode || "").trim();

  if (!rawInput) {
    return {
      status: 400,
      outcome: "NOT_FOUND",
      message: "Please scan a QR code or enter a ticket code.",
    };
  }

  return withTransaction(async (client) => {
    let lookupById: string | null = null;
    let lookupByCode: string | null = null;

    if (params.qrToken || rawInput.includes(".")) {
      const check = verifyTicketToken(rawInput);
      if (!check.valid || !check.ticketId) {
        await logCheckIn(client, {
          ticketId: null,
          ticketCode: null,
          rawInput,
          organizerId: params.organizerId,
          outcome: "INVALID_SIGNATURE",
          message:
            "Cryptographic signature check failed. This QR pass appears tampered or forged.",
        });
        return {
          status: 400,
          outcome: "INVALID_SIGNATURE",
          message:
            "INVALID QR SIGNATURE — This pass could not be verified and may be forged or tampered.",
        };
      }
      lookupById = check.ticketId;
    } else {
      lookupByCode = rawInput.toUpperCase();
    }

    const res = await client.query<
      TicketRow & { event_id: string; booking_status: BookingStatus }
    >(
      `
      SELECT t.*, b.booking_ref, b.status AS booking_status,
             u.name AS attendee_name, u.email AS attendee_email,
             e.title AS event_title, e.venue AS event_venue
      FROM tickets t
      JOIN bookings b ON b.id = t.booking_id
      JOIN users u ON u.id = t.user_id
      JOIN events e ON e.id = t.event_id
      WHERE ${lookupById ? "t.id = $1" : "UPPER(t.ticket_code) = $1"}
      LIMIT 1
      `,
      [lookupById || lookupByCode]
    );

    const ticket = res.rows[0];
    if (!ticket) {
      await logCheckIn(client, {
        ticketId: null,
        ticketCode: lookupByCode,
        rawInput,
        organizerId: params.organizerId,
        outcome: "NOT_FOUND",
        message: "No matching ticket found in the database.",
      });
      return {
        status: 404,
        outcome: "NOT_FOUND",
        message: "Ticket not found. Double-check the ticket code or QR pass.",
      };
    }

    if (ticket.event_id !== eventId) {
      await logCheckIn(client, {
        ticketId: ticket.id,
        ticketCode: ticket.ticket_code,
        rawInput,
        organizerId: params.organizerId,
        outcome: "WRONG_EVENT",
        message: "Ticket belongs to a different event.",
      });
      return {
        status: 400,
        outcome: "WRONG_EVENT",
        message: "Wrong event! This ticket is not valid for this headline event.",
        ticket: mapTicketRow(ticket),
      };
    }

    if (ticket.status === "REVOKED" || ticket.booking_status !== "CONFIRMED") {
      await logCheckIn(client, {
        ticketId: ticket.id,
        ticketCode: ticket.ticket_code,
        rawInput,
        organizerId: params.organizerId,
        outcome: "REVOKED",
        message: "Ticket has been revoked or its booking is not confirmed.",
      });
      return {
        status: 409,
        outcome: "REVOKED",
        message: "REVOKED — This ticket is no longer valid for entry.",
        ticket: mapTicketRow(ticket),
      };
    }

    // Atomic conditional UPDATE ensures simultaneous scans at two gates only let ONE person enter.
    const updateRes = await client.query<{ id: string; checked_in_at: Date }>(
      `
      UPDATE tickets
      SET status = 'CHECKED_IN',
          checked_in_at = NOW(),
          checked_in_by = $2
      WHERE id = $1
        AND status = 'VALID'
        AND checked_in_at IS NULL
      RETURNING id, checked_in_at
      `,
      [ticket.id, params.organizerId]
    );

    if (updateRes.rowCount === 1) {
      const checkedInAt = updateRes.rows[0].checked_in_at;
      await logCheckIn(client, {
        ticketId: ticket.id,
        ticketCode: ticket.ticket_code,
        rawInput,
        organizerId: params.organizerId,
        outcome: "GRANTED",
        message: `Entry granted for ${ticket.attendee_name} (Seat ${ticket.seat_label}).`,
      });
      return {
        status: 200,
        outcome: "GRANTED",
        message: `ENTRY GRANTED — Welcome, ${ticket.attendee_name}! Seat ${ticket.seat_label}.`,
        ticket: {
          ...mapTicketRow(ticket),
          status: "CHECKED_IN",
          checkedInAt: checkedInAt.toISOString(),
        },
      };
    }

    // Already checked in by an earlier scan (or concurrent race loser)
    const fresh = await client.query<{ checked_in_at: Date | null }>(
      `SELECT checked_in_at FROM tickets WHERE id = $1 LIMIT 1`,
      [ticket.id]
    );
    const prevTime = fresh.rows[0]?.checked_in_at;
    const prevStr = prevTime
      ? new Intl.DateTimeFormat("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
          timeZone: "Asia/Kolkata",
        }).format(prevTime)
      : "earlier";

    await logCheckIn(client, {
      ticketId: ticket.id,
      ticketCode: ticket.ticket_code,
      rawInput,
      organizerId: params.organizerId,
      outcome: "ALREADY_CHECKED_IN",
      message: `Duplicate scan rejected. Ticket was already checked in at ${prevStr}.`,
    });

    return {
      status: 409,
      outcome: "ALREADY_CHECKED_IN",
      message: `ALREADY USED — Seat ${ticket.seat_label} (${ticket.attendee_name}) was already checked in at ${prevStr}.`,
      ticket: {
        ...mapTicketRow(ticket),
        status: "CHECKED_IN",
        checkedInAt: prevTime ? prevTime.toISOString() : ticket.checked_in_at?.toISOString() ?? null,
      },
    };
  });
}

export async function getOrganizerOverview(eventId = DEFAULT_EVENT_ID) {
  return withTransaction(async (client) => {
    await reclaimExpiredHolds(client, eventId);

    const eventRes = await client.query<{
      id: string;
      title: string;
      venue: string;
      event_date: Date;
      total_capacity: number;
      ticket_price_paise: number;
    }>(`SELECT * FROM events WHERE id = $1 LIMIT 1`, [eventId]);

    const seatsRes = await client.query<{
      id: number;
      seat_label: string;
      row_label: string;
      seat_number: number;
      section: SeatSection;
      status: SeatStatus;
      hold_expires_at: Date | null;
      booking_id: string | null;
      holder_name: string | null;
      holder_email: string | null;
    }>(
      `
      SELECT s.id, s.seat_label, s.row_label, s.seat_number, s.section,
             s.status, s.hold_expires_at, s.booking_id,
             u.name AS holder_name, u.email AS holder_email
      FROM seats s
      LEFT JOIN bookings b ON b.id = s.booking_id
      LEFT JOIN users u ON u.id = b.user_id
      WHERE s.event_id = $1
      ORDER BY s.id ASC
      `,
      [eventId]
    );

    const bookingsRes = await client.query<BookingRow>(
      `
      SELECT b.*, u.name AS user_name, u.email AS user_email, u.college_id AS user_college_id
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      WHERE b.event_id = $1
      ORDER BY b.created_at DESC
      LIMIT 200
      `,
      [eventId]
    );

    const checkedInRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM tickets WHERE event_id = $1 AND status = 'CHECKED_IN'`,
      [eventId]
    );
    const totalTicketsRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM tickets WHERE event_id = $1 AND status IN ('VALID', 'CHECKED_IN')`,
      [eventId]
    );

    const paymentEventsRes = await client.query<{
      id: string;
      booking_id: string | null;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      event_type: string;
      source: string;
      payload: Record<string, unknown>;
      created_at: Date;
    }>(
      `
      SELECT id, booking_id, razorpay_order_id, razorpay_payment_id,
             event_type, source, payload, created_at
      FROM payment_events
      ORDER BY created_at DESC
      LIMIT 60
      `
    );

    const checkinLogsRes = await client.query<{
      id: string;
      ticket_id: string | null;
      ticket_code: string | null;
      raw_input_preview: string | null;
      outcome: CheckInOutcome;
      message: string;
      scanned_at: Date;
      organizer_name: string | null;
    }>(
      `
      SELECT c.id, c.ticket_id, c.ticket_code, c.raw_input_preview,
             c.outcome, c.message, c.scanned_at, u.name AS organizer_name
      FROM checkin_logs c
      LEFT JOIN users u ON u.id = c.organizer_id
      ORDER BY c.scanned_at DESC
      LIMIT 50
      `
    );

    let available = 0;
    let held = 0;
    let booked = 0;
    const seats: SeatView[] = seatsRes.rows.map((s) => {
      if (s.status === "AVAILABLE") available++;
      else if (s.status === "HELD") held++;
      else booked++;
      return {
        id: s.id,
        seatLabel: s.seat_label,
        rowLabel: s.row_label,
        seatNumber: s.seat_number,
        section: s.section,
        status: s.status,
        holdExpiresAt: s.hold_expires_at
          ? s.hold_expires_at.toISOString()
          : null,
        isMine: false,
        bookingId: s.booking_id,
        holderName: s.holder_name,
        holderEmail: s.holder_email,
      };
    });

    const bookings = bookingsRes.rows.map(mapBookingRow);
    const confirmedRevenuePaise = bookings
      .filter((b) => b.status === "CONFIRMED")
      .reduce((sum, b) => sum + b.amountPaise, 0);
    const refundRequiredCount = bookings.filter(
      (b) => b.status === "REFUND_REQUIRED"
    ).length;

    return {
      event: eventRes.rows[0]
        ? {
            id: eventRes.rows[0].id,
            title: eventRes.rows[0].title,
            venue: eventRes.rows[0].venue,
            eventDate: eventRes.rows[0].event_date.toISOString(),
            totalCapacity: eventRes.rows[0].total_capacity,
            ticketPricePaise: eventRes.rows[0].ticket_price_paise,
          }
        : null,
      kpis: {
        totalCapacity: seats.length,
        availableSeats: available,
        heldSeats: held,
        bookedSeats: booked,
        confirmedRevenuePaise,
        totalTickets: parseInt(totalTicketsRes.rows[0]?.count || "0", 10),
        checkedInCount: parseInt(checkedInRes.rows[0]?.count || "0", 10),
        refundRequiredCount,
      },
      paymentMode: getPaymentMode(),
      seats,
      bookings,
      paymentEvents: paymentEventsRes.rows.map((e) => ({
        id: e.id,
        bookingId: e.booking_id,
        razorpayOrderId: e.razorpay_order_id,
        razorpayPaymentId: e.razorpay_payment_id,
        eventType: e.event_type,
        source: e.source,
        payload: e.payload,
        createdAt: e.created_at.toISOString(),
      })),
      checkinLogs: checkinLogsRes.rows.map((c) => ({
        id: c.id,
        ticketId: c.ticket_id,
        ticketCode: c.ticket_code,
        rawInputPreview: c.raw_input_preview,
        outcome: c.outcome,
        message: c.message,
        scannedAt: c.scanned_at.toISOString(),
        organizerName: c.organizer_name,
      })),
      serverTime: new Date().toISOString(),
    };
  });
}
