# FestPass

Concurrency-safe event ticketing and venue check-in platform built for a 100-seat college fest headline event (flat price ₹199, 5-minute reservation holds, Razorpay Test Mode, HMAC-SHA256 QR passes).

- Live Demo: https://festpass-ticketing.vercel.app
- Repository: https://github.com/Dhyanesh2603/festpass-ticketing

## Demo Accounts

Use the quick-fill buttons on `/auth/login` or sign in with:

| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| Attendee | `attendee@festpass.edu` | `Attendee@123` | Browse seat map, hold seats, pay, download/print QR tickets |
| Organizer | `organizer@festpass.edu` | `Organizer@123` | Attendee capabilities plus KPI dashboard, seat inspector, transactions, refund reconciliation, hold sweep, Gate 2 QR scanner |

Public registration at `/auth/register` creates `ATTENDEE` accounts only.

## Features

- **Role-Based Auth**: HTTP-only JWT cookies (`jose`, `bcryptjs`) with database role verification on protected routes (`401` unauthenticated, `403` insufficient role).
- **10x10 Auditorium Seat Map (`A1`–`J10`)**: Tracks `AVAILABLE`, `HELD`, `BOOKED`, and user-owned seat states across front, mid, and balcony zones with 5-second polling and `SKIP LOCKED` auto-pick.
- **5-Minute Atomic Holds**: Locks seat rows in PostgreSQL, creates a `PENDING` booking with server-computed `expires_at = NOW() + 300s`, and syncs the client countdown against `serverTime` to avoid browser clock skew.
- **Expired Hold Reclamation**: Reclaimed lazily inside seat/booking/event requests and via `/api/cron/expire-holds` (authorized by `CRON_SECRET` or organizer session, plus manual sweep in `/organizer`).
- **Razorpay Test Mode & Built-in Simulator**:
  - Uses the `razorpay` Node SDK and `https://checkout.razorpay.com/v1/checkout.js` when `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are set.
  - Falls back to a built-in Test Mode Simulator when keys are omitted, exercising the same HMAC-SHA256 signature verification and idempotent webhook pipeline for success (`/api/payments/verify`), payment failure (retaining the active hold), and client-drop recovery (`payment.captured` webhook).
  - The simulator endpoint returns `403` whenever live Razorpay keys are configured.
- **Signed QR Tickets**: Each confirmed seat receives a ticket code (`AURA26-<SEAT>-<RAND5>`) and an HMAC-SHA256 payload:
  ```text
  v1.<ticket_uuid>.<base64url(HMAC_SHA256(TICKET_SIGNING_SECRET, "v1.<ticket_uuid>"))>
  ```
  Attendees can view, copy, download PNG QR codes, or print passes from `/tickets`.
- **Organizer Console (`/organizer`) & Check-in Scanner (`/organizer/checkin`)**: Revenue and occupancy metrics, seat inspector, transaction search, refund reconciliation (`REFUND_REQUIRED` to `REFUNDED`), audit log, and camera (`html5-qrcode`) or manual QR verification returning `GRANTED`, `ALREADY_CHECKED_IN`, `INVALID_SIGNATURE`, `REVOKED`, or `NOT_FOUND`.

## Stack

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| Framework | Next.js 15 (App Router, TypeScript) | Unified SSR pages, API routes, and Vercel deployment |
| Styling | Tailwind CSS v4 | Component styling with `@media print` pass layouts |
| Database | PostgreSQL (Neon Serverless) | ACID transactions, `FOR UPDATE [SKIP LOCKED]`, partial unique indexes, and CHECK constraints eliminate overbooking without an external lock service |
| DB Driver | `pg` (lazy-initialized pool) | Direct control over `BEGIN`/`COMMIT`/`ROLLBACK`, row locks, and SQLSTATE error codes (`23505`); safe during `next build` without `DATABASE_URL` |
| Auth | `jose` + `bcryptjs` | Stateless HTTP-only JWT cookies with per-request DB role lookup in `getSessionUser()` |
| Payments | `razorpay` SDK + HMAC-SHA256 | Live Razorpay Test Mode when configured; deterministic local simulator otherwise |
| QR | `qrcode` + `html5-qrcode` | Client-side PNG rendering and webcam/mobile scanning with manual fallback |

## Concurrency & Consistency Design

### Seat Reservation
Each seat (`A1`–`J10`) is a row in `seats` with a database-enforced state invariant:

```sql
CONSTRAINT chk_seat_state_consistency CHECK (
  (status = 'AVAILABLE' AND booking_id IS NULL AND hold_expires_at IS NULL) OR
  (status = 'HELD'      AND booking_id IS NOT NULL AND hold_expires_at IS NOT NULL) OR
  (status = 'BOOKED'    AND booking_id IS NOT NULL AND hold_expires_at IS NULL)
)
```

In `src/lib/booking-service.ts`:
1. **Deadlock-free lock ordering**: Explicit seat selections execute `SELECT ... FROM seats WHERE seat_label = ANY($1) ORDER BY id ASC FOR UPDATE`.
2. **Non-blocking auto-pick**: Quick Auto-Pick executes `SELECT ... WHERE status = 'AVAILABLE' ORDER BY id ASC LIMIT $1 FOR UPDATE SKIP LOCKED`.
3. **No DB locks across external HTTP calls**: Seats are locked and committed in Phase 1 (`PENDING` booking). Razorpay `orders.create` runs in Phase 2 outside the transaction; on failure, a compensating transaction releases the seats and marks the booking `FAILED`.
4. **Anti-hoarding**: Partial unique index `idx_one_pending_booking_per_user` limits each attendee to one active `PENDING` hold, and a server check caps confirmed seats at 4 per user.

### Payment Idempotency
- `POST /api/payments/verify` and `POST /api/webhooks/razorpay` share `confirmBookingPayment()` with a `FOR UPDATE` lock on the booking row.
- HMAC-SHA256 verification uses `crypto.timingSafeEqual`.
- Duplicate callbacks/webhooks observe `booking.status === 'CONFIRMED'`, log `DUPLICATE_IGNORED` in `payment_events`, and return `200` with existing tickets.
- Partial unique index `idx_one_active_ticket_per_seat` on `tickets(event_id, seat_id) WHERE status IN ('VALID', 'CHECKED_IN')` enforces at most one active ticket per seat.

### Atomic Check-in
Tampered tokens fail HMAC-SHA256 verification before DB mutation (`400 INVALID_SIGNATURE`). Valid tokens run:

```sql
UPDATE tickets
SET status = 'CHECKED_IN', checked_in_at = NOW(), checked_in_by = $2
WHERE id = $1 AND status = 'VALID' AND checked_in_at IS NULL
RETURNING id, checked_in_at
```

Concurrent scans of the same QR code yield one `200 GRANTED` and `409 ALREADY_CHECKED_IN` for all others.

## Edge Cases & Mitigations

| Scenario | Mitigation |
| :--- | :--- |
| Concurrent claims on the same seat | `FOR UPDATE` serializes transactions; first gets `201`, others `409 SEAT_UNAVAILABLE` |
| Demand spike exceeding 100 seats | `ORDER BY id ASC FOR UPDATE` / `SKIP LOCKED` and seat invariants cap claimed seats at 100 |
| Double-submit or multi-tab holds | `idempotency_key` unique constraint replays original booking; `idx_one_pending_booking_per_user` blocks extra holds |
| Client disconnects after payment | Signed `payment.captured` / `order.paid` webhook confirms booking server-side |
| Simultaneous verify callback and webhook | `FOR UPDATE` on booking row makes confirmation idempotent; duplicate logged as `DUPLICATE_IGNORED` |
| Failed payment or cancelled checkout | Logged as `PAYMENT_FAILED`; `PENDING` hold remains active until `expires_at` for retry |
| Late payment after hold expiry (seats free) | `confirmBookingPayment` re-acquires seats atomically, mints tickets, logs `LATE_PAYMENT_RECOVERED` |
| Late payment after hold expiry (seats taken) | Booking transitions to `REFUND_REQUIRED` with `razorpay_payment_id` preserved for organizer refund |
| Browser clock skew | API returns `serverTime`; client computes offset once on mount |
| Razorpay `orders.create` failure | Compensating transaction releases `HELD` seats and marks booking `FAILED` |
| Forged QR payload | Constant-time HMAC-SHA256 check rejects with `400 INVALID_SIGNATURE` |
| Simultaneous double-scan at two gates | Conditional `UPDATE ... WHERE status = 'VALID' AND checked_in_at IS NULL` grants entry once |
| Payment ID replay across bookings | `razorpay_payment_id UNIQUE` constraint + pre-check logs `PAYMENT_ID_REPLAY_BLOCKED` (`409`) |
| Attendee calling organizer endpoints | `requireOrganizer()` verifies DB role and returns `403` |
| Cron frequency limits on Vercel Hobby | Daily fallback cron in `vercel.json` (`0 0 * * *`), supplemented by lazy reclamation on requests and manual/external `/api/cron/expire-holds` calls |

## Local Setup

### Prerequisites
- Node.js 20+
- PostgreSQL 15+ (local, Neon, or Supabase)

### Steps

```bash
npm install
cp .env.example .env.local
# Set DATABASE_URL, AUTH_SECRET, TICKET_SIGNING_SECRET, CRON_SECRET, RAZORPAY_SIMULATOR_SECRET
# Optional: set RAZORPAY_KEY_ID, NEXT_PUBLIC_RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET

# Apply schema and seed event, 100 seats, and demo accounts (idempotent)
npx tsx src/db/setup.ts

npm run dev
```

App runs at `http://localhost:3000`.

### Enabling Live Razorpay Test Mode
1. Switch your Razorpay Dashboard to Test Mode and generate `rzp_test_*` keys.
2. Set `RAZORPAY_KEY_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.
3. Point a Razorpay webhook to `https://<your-domain>/api/webhooks/razorpay` for `payment.captured`, `order.paid`, and `payment.failed`.

## Verification Suite

With the server running against a clean seeded database:

```bash
npx tsx scripts/verify-all.ts
```

Covers RBAC (`401`/`403`/`200`), 30-way contention on seat `A1`, 29-user capacity overflow (116 requested vs. 99 remaining), payment/webhook idempotency, failed-payment hold retention, hold expiry and late-payment recovery/refund flow, and 10-way concurrent QR check-in. Resets test data automatically.

## API Overview

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register attendee account |
| `POST` | `/api/auth/login` | Public | Authenticate and set HTTP-only JWT cookie |
| `POST` | `/api/auth/logout` | Public | Clear session cookie |
| `GET` | `/api/auth/me` | Public | Return active session user |
| `GET` | `/api/event` | Public | Reclaim expired holds and return event + 100-seat snapshot |
| `POST` | `/api/bookings/reserve` | User | Atomically hold seats (5 min) and create payment order |
| `GET` | `/api/bookings` | User | List user bookings and signed QR tickets |
| `GET` | `/api/bookings/[id]` | Owner/Org | Booking details and `serverTime` |
| `POST` | `/api/bookings/[id]/cancel` | Owner | Release pending hold immediately |
| `POST` | `/api/payments/verify` | Owner | Verify HMAC-SHA256 Razorpay signature and mint QR passes |
| `POST` | `/api/payments/fail` | Owner | Log failed payment while retaining active hold |
| `POST` | `/api/payments/simulate` | Owner | Built-in Test Mode Simulator (disabled when live keys are set) |
| `POST` | `/api/webhooks/razorpay` | HMAC | Idempotent webhook handler (`payment.captured`, `order.paid`, `payment.failed`) |
| `GET` | `/api/organizer/overview` | Organizer | KPIs, seat inspector data, transactions, payment and check-in logs |
| `POST` | `/api/organizer/refund` | Organizer | Issue refund for `REFUND_REQUIRED` bookings |
| `POST` | `/api/organizer/checkin` | Organizer | Verify QR signature and atomically check in attendee |
| `GET`/`POST` | `/api/cron/expire-holds` | Cron/Org | Reclaim expired holds and release seats |
