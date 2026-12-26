# FestPass — AURA '26 College Fest Ticketing & Check-in Platform

A concurrency-safe, full-stack event ticketing and venue entry web application built for a college fest headline event (**100 seats · ₹199 flat price · 5-minute reservation holds · Razorpay Test Mode · HMAC-SHA256 QR passes**).

> **Live Demo URL:** https://festpass-ticketing.vercel.app  
> **GitHub Repository:** https://github.com/Dhyanesh2603/festpass-ticketing

---

## Demo Credentials

Use the one-click buttons on `/auth/login` or enter these credentials:

| Role | Email | Password | Access |
|------|-------|----------|--------|
| **Attendee** | `attendee@festpass.edu` | `Attendee@123` | Browse seat map, reserve seats, pay, download/print QR tickets |
| **Organizer** | `organizer@festpass.edu` | `Organizer@123` | Attendee access + live KPI console, seat inspector, transactions, refund reconciliation, expired-hold sweep, Gate 2 QR scanner |

*(Public registration at `/auth/register` always creates least-privileged `ATTENDEE` accounts.)*

---

## Key Features

- **Role-Based Authentication & Authorization**: Custom HTTP-only JWT cookies (`jose` + `bcryptjs`) backed by DB role verification on every protected route. Strict `401` (unauthenticated) / `403` (attendee on organizer endpoints) enforcement.
- **Live 10×10 Auditorium Seat Map (`A1`–`J10`)**: Real-time seat states (`AVAILABLE`, `HELD`, `BOOKED`, `YOUR HOLD`/`YOUR SEAT`), front/mid/balcony zones, 5-second auto-sync, plus **Quick Auto-Pick Best Available** (`SKIP LOCKED`).
- **5-Minute Atomic Seat Holds**: Reserving seats atomically locks rows in PostgreSQL, issues a `PENDING` booking with server-calculated `expires_at = NOW() + 300s`, and displays a **drift-free server-synced countdown timer** (immune to browser clock skew).
- **Abandoned Reservation Reclamation**: Expired `PENDING` holds are reclaimed both **lazily and transactionally** on every seat/booking/event request and via `/api/cron/expire-holds` (authorized by `CRON_SECRET` or organizer session; manual **Sweep Expired Holds** button in the organizer console).
- **Razorpay Test Mode + Automatic Built-in Simulator**:
  - When `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are configured, FestPass uses the official `razorpay` Node SDK and loads `https://checkout.razorpay.com/v1/checkout.js`.
  - When those keys are absent (e.g. instant out-of-the-box evaluation), FestPass automatically switches to a clearly labeled **Razorpay Test Mode Simulator** that executes the **exact same HMAC-SHA256 signature verification and idempotent webhook pipeline**, allowing reviewers to interactively test:
    1. Payment Success (`/api/payments/verify`)
    2. Bank Decline / Payment Failure (logs failure while keeping the 5-minute hold alive for retry)
    3. Client Network Drop + Asynchronous Webhook Recovery (`payment.captured`)
- **Cryptographic QR Tickets**: Each confirmed seat generates a unique ticket code (`AURA26-<SEAT>-<RAND5>`) and an HMAC-SHA256 signed QR payload:
  ```
  v1.<ticket_uuid>.<base64url(HMAC_SHA256(TICKET_SIGNING_SECRET, "v1.<ticket_uuid>"))>
  ```
  Attendees can view, copy the signed token, download PNG QR codes, or print passes from `/tickets`.
- **Organizer Operations Dashboard (`/organizer`)**: Live revenue, seat occupancy, check-in count, refund alerts, clickable seat inspector, searchable/filterable transactions table, one-click refund reconciliation (`REFUND_REQUIRED` → `REFUNDED`), expired-hold sweep, and immutable payment/hold audit stream.
- **Gate 2 QR Check-in Scanner (`/organizer/checkin`)**: Live camera scanning (`html5-qrcode`) plus manual token/code verification with bold visual banners (`GRANTED`, `ALREADY_CHECKED_IN`, `INVALID_SIGNATURE`, `REVOKED`, `NOT_FOUND`) and recent scan audit log.

---

## Tech Stack & Rationale

| Layer | Choice | Why This Choice (and Trade-offs) |
|-------|--------|----------------------------------|
| Framework | **Next.js 15 (App Router, TypeScript)** | Single codebase for SSR pages, REST API routes, and zero-config Vercel deployment. |
| Styling | **Tailwind CSS v4** | Fast, consistent dark-luxe UI with print-friendly pass styling (`@media print`). |
| Database | **PostgreSQL (Neon Serverless)** | Strong ACID transactions, `SELECT ... FOR UPDATE [SKIP LOCKED]`, partial unique indexes, and CHECK constraints make overbooking mathematically impossible without needing a separate Redis lock service. |
| DB Driver | **`pg` (lazy-initialized pool)** | Full control over explicit transactions (`BEGIN` / `COMMIT` / `ROLLBACK`), row locks, and error codes (`23505`). Lazy initialization keeps `next build` safe even without `DATABASE_URL`. |
| Auth | **`jose` JWT + `bcryptjs`** | Lightweight, stateless HTTP-only cookie verification with zero external vendor lock-in; role is re-read from Postgres in `getSessionUser()` so privilege revocation takes effect immediately. |
| Payments | **`razorpay` SDK + HMAC-SHA256 + Simulator fallback** | Real Razorpay Test Mode support out of the box when credentials are supplied, while remaining 100% testable end-to-end without credentials. Simulator is strictly disabled (`403`) whenever live Razorpay keys are set. |
| QR Codes | **`qrcode` + `html5-qrcode`** | Client-side PNG data-URL rendering + live mobile/webcam QR scanning with manual input fallback. |

---

## Architecture & Concurrency Design

### 1. Zero-Overbooking Seat Reservation
Every seat (`A1`–`J10`) is an explicit physical row in the `seats` table with a **database-enforced state invariant**:
```sql
CONSTRAINT chk_seat_state_consistency CHECK (
  (status = 'AVAILABLE' AND booking_id IS NULL AND hold_expires_at IS NULL) OR
  (status = 'HELD'      AND booking_id IS NOT NULL AND hold_expires_at IS NOT NULL) OR
  (status = 'BOOKED'    AND booking_id IS NOT NULL AND hold_expires_at IS NULL)
)
```
When reserving seats (`src/lib/booking-service.ts`):
1. **Deadlock-free ordering**: Explicit seat picks run `SELECT ... FROM seats WHERE seat_label = ANY($1) ORDER BY id ASC FOR UPDATE`. Concurrent users picking overlapping sets like `[A1, A2]` and `[A2, A1]` always acquire locks in the same ascending order.
2. **Non-blocking auto-pick**: Quick Auto-Pick runs `SELECT ... WHERE status = 'AVAILABLE' ORDER BY id ASC LIMIT $1 FOR UPDATE SKIP LOCKED`, allowing parallel booking waves to divide remaining inventory cleanly without stalling.
3. **No DB locks over HTTP**: Seats are locked and committed in Phase 1 (`PENDING` booking). The external Razorpay `orders.create` HTTP call runs in Phase 2 **outside** the database transaction. If order creation fails, a compensating transaction immediately releases the seats and marks the booking `FAILED`.
4. **Anti-hoarding constraints**: Partial unique index `idx_one_pending_booking_per_user` limits each attendee to at most 1 active `PENDING` hold across tabs, and a server check caps confirmed seats at `4` per user.

### 2. Payment Consistency & Idempotent Webhooks
- Both `POST /api/payments/verify` and `POST /api/webhooks/razorpay` call the exact same transactional `confirmBookingPayment()` routine with `FOR UPDATE` locking on the `bookings` row.
- **HMAC-SHA256 verification** uses `crypto.timingSafeEqual` to prevent timing attacks.
- **Duplicate callbacks & webhook retries** hit `if (booking.status === 'CONFIRMED')`, log `DUPLICATE_IGNORED` in `payment_events`, and return `200` with the existing tickets — zero double charges or duplicate tickets.
- **Partial unique index** `idx_one_active_ticket_per_seat` on `tickets(event_id, seat_id) WHERE status IN ('VALID', 'CHECKED_IN')` enforces a hard physical guarantee of at most one valid pass per seat.

### 3. Anti-Misuse QR Ticket Validation
- Tampered tokens fail constant-time HMAC-SHA256 validation before querying check-in updates (`400 INVALID_SIGNATURE`).
- Valid tokens execute an **atomic conditional update**:
  ```sql
  UPDATE tickets
  SET status = 'CHECKED_IN', checked_in_at = NOW(), checked_in_by = $2
  WHERE id = $1 AND status = 'VALID' AND checked_in_at IS NULL
  RETURNING id, checked_in_at
  ```
- If two people present screenshots of the same QR code at Gate 1 and Gate 2 at the exact same millisecond, Postgres guarantees **exactly one** gets `200 GRANTED` and the other gets `409 ALREADY_CHECKED_IN` with the exact timestamp of first entry.

---

## Identified Edge Cases & Mitigations

| Edge Case | Mitigation |
|-----------|------------|
| **Two users click the last seat at the same millisecond** | Row-level `FOR UPDATE` lock serializes both transactions; first gets `201`, second gets `409 SEAT_UNAVAILABLE`. |
| **Sudden spike (30+ concurrent requests exceeding 100 seats)** | `ORDER BY id ASC FOR UPDATE` / `SKIP LOCKED` + seat-row invariants cap total claimed seats strictly at 100. |
| **User clicks "Reserve" twice / refreshes mid-request** | `idempotency_key` unique constraint replays the original booking, and `idx_one_pending_booking_per_user` blocks duplicate holds across tabs. |
| **Client browser closes or network drops after UPI debit** | Signed `payment.captured` / `order.paid` webhook hits `/api/webhooks/razorpay` and confirms the booking server-side automatically. |
| **Both Checkout verify callback AND Razorpay webhook arrive simultaneously** | `FOR UPDATE` on booking row + status check ensures idempotent confirmation: exactly one set of QR tickets minted; second call logged as `DUPLICATE_IGNORED`. |
| **Payment fails / user cancels card popup** | Logged as `PAYMENT_FAILED` while keeping the `PENDING` hold alive until `expires_at` so the attendee can retry without losing their seats. |
| **Payment succeeds AFTER the 5-min hold expired (seats still free)** | `confirmBookingPayment` re-acquires the originally requested seats atomically, transitions booking to `CONFIRMED`, mints QR passes, and logs `LATE_PAYMENT_RECOVERED`. |
| **Payment succeeds AFTER the 5-min hold expired (seats taken / event full)** | Never overbooks! Booking transitions to `REFUND_REQUIRED` with `razorpay_payment_id` preserved; organizer triggers refund via `/api/organizer/refund` → `REFUNDED`. |
| **Client clock skew on countdown timer** | API returns `serverTime`; `CountdownTimer` calculates the offset once on mount so the countdown reflects true database expiry time. |
| **Razorpay `orders.create` fails after locking seats** | Compensating transaction immediately resets `HELD` seats back to `AVAILABLE` and marks the booking `FAILED`. |
| **Forged / tampered QR screenshot** | Constant-time HMAC-SHA256 verification rejects altered `v1.<id>.<sig>` tokens immediately and logs `INVALID_SIGNATURE`. |
| **Simultaneous double-scan of one ticket at two gates** | Atomic `UPDATE ... WHERE status = 'VALID' AND checked_in_at IS NULL` grants entry strictly once; duplicates return `409 ALREADY_CHECKED_IN`. |
| **Replayed payment ID across different bookings** | `razorpay_payment_id UNIQUE` constraint + explicit pre-check logs `PAYMENT_ID_REPLAY_BLOCKED` and returns `409`. |
| **Attendee tries calling organizer or check-in APIs** | Server verifies DB role in `requireOrganizer()` and rejects with `403 Forbidden`. |
| **Hobby-tier cron frequency limits** | `vercel.json` schedules a daily fallback cron (`0 0 * * *`), while primary hold reclamation runs lazily and transactionally on every seat/booking/event request plus manual sweep / external scheduler calls to `/api/cron/expire-holds`. |

---

## Local Setup

### Prerequisites
- Node.js 20+
- A PostgreSQL database (Neon, Supabase, or local Postgres 15+)

### Steps
```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Fill in DATABASE_URL, AUTH_SECRET, TICKET_SIGNING_SECRET, CRON_SECRET, RAZORPAY_SIMULATOR_SECRET
# Optional: add RAZORPAY_KEY_ID, NEXT_PUBLIC_RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
# to switch from the built-in Test Mode Simulator to live Razorpay Test Mode.

# 3. Apply schema & seed 100 seats + headline event + demo accounts (idempotent)
npx tsx src/db/setup.ts

# 4. Run development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Enabling Live Razorpay Test Mode
1. Create a free Razorpay account and switch the dashboard to **Test Mode**.
2. Generate API keys (`rzp_test_...`) and set:
   - `RAZORPAY_KEY_ID`
   - `NEXT_PUBLIC_RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`
3. Configure a webhook in Razorpay Dashboard pointing to `https://<your-domain>/api/webhooks/razorpay` for `payment.captured`, `order.paid`, and `payment.failed`, and set `RAZORPAY_WEBHOOK_SECRET`.
4. The app automatically detects live keys, loads Razorpay Checkout (`checkout.js`), and disables the built-in simulator endpoint (`403`).

---

## Automated Concurrency & Edge-Case Verification

With the server running (`npm run dev` or `npm start`) on a clean seeded database:

```bash
npx tsx scripts/verify-all.ts
```

The script verifies:
1. RBAC (`401` unauthenticated, `403` attendee, `200` organizer).
2. **Exact-seat race condition**: 30 concurrent users competing for `A1` → **1 winner, 29 conflicts (`409`)**.
3. **Capacity overflow wave**: 29 concurrent users auto-picking 4 seats each (116 demand > 99 remaining) → zero overbooking, exact DB counts.
4. **Payment idempotency**: Simultaneous `/api/payments/verify` + duplicate verify + signed `/api/webhooks/razorpay` → exactly 1 ticket minted.
5. **Failed payment retention**: Card decline keeps the 5-minute hold active for retry.
6. **Hold expiry & late payments**: Expired hold sweep + late payment recovery when seats are free + `REFUND_REQUIRED` → `REFUNDED` when seats are taken.
7. **Anti-fraud check-in**: Tampered QR signature rejected (`400 INVALID_SIGNATURE`) + 10 concurrent scans of the same valid ticket → **1 `GRANTED`, 9 `ALREADY_CHECKED_IN`**.
8. Automatically cleans up test data and resets all 100 seats to `AVAILABLE`.

---

## API Overview

| Method | Endpoint | Auth | Purpose |
|--------|----------|------|---------|
| `POST` | `/api/auth/register` | Public | Register attendee account |
| `POST` | `/api/auth/login` | Public | Sign in and set HTTP-only JWT cookie |
| `POST` | `/api/auth/logout` | Public | Clear session cookie |
| `GET` | `/api/auth/me` | Public | Return active session user |
| `GET` | `/api/event` | Public | Reclaim expired holds & return event + 100-seat snapshot |
| `POST` | `/api/bookings/reserve` | User | Atomically hold seats (5 min) & create payment order |
| `GET` | `/api/bookings` | User | List own bookings and signed QR tickets |
| `GET` | `/api/bookings/[id]` | Owner/Org | Single booking details + `serverTime` |
| `POST` | `/api/bookings/[id]/cancel` | Owner | Release pending hold immediately |
| `POST` | `/api/payments/verify` | Owner | Verify HMAC-SHA256 Razorpay signature & mint QR passes |
| `POST` | `/api/payments/fail` | Owner | Log failed attempt without releasing active hold |
| `POST` | `/api/payments/simulate` | Owner | Built-in Test Mode Simulator (disabled when live keys exist) |
| `POST` | `/api/webhooks/razorpay` | HMAC | Idempotent webhook handler (`payment.captured`, `order.paid`, `payment.failed`) |
| `GET` | `/api/organizer/overview` | Organizer | KPIs, seat inspector data, transactions, payment & check-in logs |
| `POST` | `/api/organizer/refund` | Organizer | Issue refund for `REFUND_REQUIRED` bookings |
| `POST` | `/api/organizer/checkin` | Organizer | Verify QR signature & atomically check in attendee |
| `GET`/`POST` | `/api/cron/expire-holds` | Cron/Org | Reclaim expired holds and release seats |
