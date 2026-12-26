-- FestPass Database Schema
-- Enforces strict invariants against overbooking, double charges, duplicate holds, and double check-ins.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  college_id TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'ATTENDEE' CHECK (role IN ('ATTENDEE', 'ORGANIZER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  description TEXT NOT NULL,
  venue TEXT NOT NULL,
  event_date TIMESTAMPTZ NOT NULL,
  doors_open TIMESTAMPTZ NOT NULL,
  total_capacity INT NOT NULL CHECK (total_capacity > 0),
  ticket_price_paise INT NOT NULL CHECK (ticket_price_paise > 0),
  hold_duration_seconds INT NOT NULL DEFAULT 300 CHECK (hold_duration_seconds > 0),
  max_seats_per_user INT NOT NULL DEFAULT 4 CHECK (max_seats_per_user > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SOLD_OUT', 'PAUSED', 'ENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_ref TEXT NOT NULL UNIQUE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seat_count INT NOT NULL CHECK (seat_count BETWEEN 1 AND 10),
  seat_labels TEXT[] NOT NULL,
  amount_paise INT NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL CHECK (status IN (
    'PENDING',
    'CONFIRMED',
    'EXPIRED',
    'CANCELLED',
    'FAILED',
    'REFUND_REQUIRED',
    'REFUNDED'
  )),
  expires_at TIMESTAMPTZ NOT NULL,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  razorpay_signature TEXT,
  payment_mode TEXT NOT NULL DEFAULT 'SIMULATOR' CHECK (payment_mode IN ('RAZORPAY_LIVE', 'SIMULATOR')),
  payment_verified_via TEXT,
  idempotency_key TEXT UNIQUE,
  failure_reason TEXT,
  refund_id TEXT,
  refund_reason TEXT,
  refunded_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- At most one active pending hold per user per event (prevents seat hoarding across tabs).
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_pending_booking_per_user
  ON bookings(event_id, user_id)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_bookings_event_status_expires
  ON bookings(event_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_bookings_user_created
  ON bookings(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS seats (
  id SERIAL PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  seat_label TEXT NOT NULL,
  row_label CHAR(1) NOT NULL,
  seat_number INT NOT NULL,
  section TEXT NOT NULL CHECK (section IN ('FRONT', 'MID', 'BALCONY')),
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'HELD', 'BOOKED')),
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  hold_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, seat_label),
  -- Physical state invariant: status, booking_id, and hold_expires_at can never drift out of sync.
  CONSTRAINT chk_seat_state_consistency CHECK (
    (status = 'AVAILABLE' AND booking_id IS NULL AND hold_expires_at IS NULL) OR
    (status = 'HELD' AND booking_id IS NOT NULL AND hold_expires_at IS NOT NULL) OR
    (status = 'BOOKED' AND booking_id IS NOT NULL AND hold_expires_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_seats_event_status
  ON seats(event_id, status);

CREATE INDEX IF NOT EXISTS idx_seats_booking_id
  ON seats(booking_id);

CREATE TABLE IF NOT EXISTS tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code TEXT NOT NULL UNIQUE,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seat_id INT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
  seat_label TEXT NOT NULL,
  qr_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'CHECKED_IN', 'REVOKED')),
  checked_in_at TIMESTAMPTZ,
  checked_in_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- At most one valid or checked-in ticket can ever exist for a physical seat.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_ticket_per_seat
  ON tickets(event_id, seat_id)
  WHERE status IN ('VALID', 'CHECKED_IN');

CREATE INDEX IF NOT EXISTS idx_tickets_booking_id
  ON tickets(booking_id);

CREATE INDEX IF NOT EXISTS idx_tickets_user_id
  ON tickets(user_id);

CREATE TABLE IF NOT EXISTS payment_events (
  id BIGSERIAL PRIMARY KEY,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_events_booking
  ON payment_events(booking_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_events_order
  ON payment_events(razorpay_order_id);

CREATE TABLE IF NOT EXISTS checkin_logs (
  id BIGSERIAL PRIMARY KEY,
  ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
  ticket_code TEXT,
  raw_input_preview TEXT,
  organizer_id UUID REFERENCES users(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL CHECK (outcome IN (
    'GRANTED',
    'ALREADY_CHECKED_IN',
    'INVALID_SIGNATURE',
    'NOT_FOUND',
    'REVOKED',
    'WRONG_EVENT'
  )),
  message TEXT NOT NULL,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_checkin_logs_scanned_at
  ON checkin_logs(scanned_at DESC);
