"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Clock,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { CountdownTimer } from "@/components/CountdownTimer";
import { SeatMap } from "@/components/SeatMap";
import { formatEventDate, formatINR } from "@/lib/format";
import type { EventSnapshot, SeatView } from "@/lib/types";

export default function HomePage() {
  const router = useRouter();
  const { user } = useAuth();

  const [snapshot, setSnapshot] = useState<EventSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [reserving, setReserving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadSnapshot = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await fetch("/api/event", { cache: "no-store" });
      const data = (await res.json()) as EventSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to load event.");
      setSnapshot(data);
      setSelectedLabels((prev) =>
        prev.filter((label) =>
          data.seats.some(
            (s) => s.seatLabel === label && s.status === "AVAILABLE"
          )
        )
      );
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "Could not load event.");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(false);
    const id = window.setInterval(() => void loadSnapshot(true), 5000);
    return () => window.clearInterval(id);
  }, [loadSnapshot, user?.id]);

  function handleToggleSeat(seat: SeatView) {
    if (seat.status !== "AVAILABLE" || !snapshot) return;
    setError(null);
    setSelectedLabels((prev) => {
      if (prev.includes(seat.seatLabel)) {
        return prev.filter((l) => l !== seat.seatLabel);
      }
      if (prev.length >= snapshot.event.maxSeatsPerUser) {
        setError(
          `Maximum ${snapshot.event.maxSeatsPerUser} seats allowed per attendee.`
        );
        return prev;
      }
      return [...prev, seat.seatLabel].sort();
    });
  }

  async function handleReserve(options: {
    seatLabels?: string[];
    quantity?: number;
  }) {
    if (!user) {
      router.push("/auth/login?next=/");
      return;
    }

    setReserving(true);
    setError(null);
    try {
      const idempotencyKey = `web_${crypto.randomUUID()}`;
      const res = await fetch("/api/bookings/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...options, idempotencyKey }),
      });
      const data = (await res.json()) as {
        booking?: { id: string };
        error?: string;
        code?: string;
        details?: { bookingId?: string };
      };

      if (!res.ok) {
        if (data.code === "ACTIVE_HOLD_EXISTS" && data.details?.bookingId) {
          router.push(`/checkout/${data.details.bookingId}`);
          return;
        }
        setError(data.error || "Could not reserve seats.");
        await loadSnapshot(true);
        return;
      }

      if (data.booking?.id) {
        router.push(`/checkout/${data.booking.id}`);
      }
    } catch {
      setError("Network error while reserving seats. Please retry.");
    } finally {
      setReserving(false);
    }
  }

  if (loading && !snapshot) {
    return (
      <div className="space-y-6">
        <div className="h-56 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="h-[520px] animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
          <div className="h-72 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="editorial-card mx-auto my-12 max-w-lg rounded-2xl p-8 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-[#BE123C]" />
        <h2 className="mt-3 text-lg font-bold text-[#161412]">
          Event unavailable
        </h2>
        <p className="mt-1 text-sm text-[#5C574F]">
          {error || "Please check database connectivity and try again."}
        </p>
        <button
          onClick={() => void loadSnapshot(false)}
          className="mt-5 rounded-lg bg-[#161412] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2C2824]"
        >
          Retry
        </button>
      </div>
    );
  }

  const { event, counts, seats, activeBooking, paymentMode, serverTime } =
    snapshot;
  const soldPct = Math.round(((counts.booked + counts.held) / counts.total) * 100);
  const bookedPct = Math.round((counts.booked / counts.total) * 100);
  const subtotalPaise = selectedLabels.length * event.ticketPricePaise;

  return (
    <div className="space-y-8">
      {/* Active Hold Resume Banner */}
      {activeBooking && (
        <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
            <div>
              <p className="text-sm font-semibold text-[#161412]">
                You have an active 5-minute hold on seat(s){" "}
                <span className="font-mono text-[#E04F2E]">
                  {activeBooking.seatLabels.join(", ")}
                </span>
              </p>
              <div className="mt-0.5 flex items-center gap-3 text-xs text-[#5C574F]">
                <span className="font-mono">Ref: {activeBooking.bookingRef}</span>
                <CountdownTimer
                  expiresAt={activeBooking.expiresAt}
                  serverTime={serverTime}
                  compact
                  onExpire={() => void loadSnapshot(true)}
                />
              </div>
            </div>
          </div>
          <Link
            href={`/checkout/${activeBooking.id}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#161412] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#2C2824]"
          >
            Resume Checkout
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Editorial Event Hero */}
      <section className="editorial-card overflow-hidden rounded-2xl">
        <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_320px] lg:items-center lg:p-10">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md border border-[#F8C9BC] bg-[#FFF1ED] px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#C73E1F]">
                Headline Event
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                  paymentMode === "RAZORPAY_LIVE"
                    ? "border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]"
                    : "border-[#E6E1D8] bg-[#F3EFE8] text-[#5C574F]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {paymentMode === "RAZORPAY_LIVE"
                  ? "Razorpay Test Mode"
                  : "Razorpay Test Mode Simulator"}
              </span>
            </div>

            <h1 className="font-display text-3xl font-bold tracking-tight text-[#161412] sm:text-4xl lg:text-[42px] lg:leading-[1.1]">
              {event.title}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[#5C574F] sm:text-base">
              {event.description}
            </p>

            <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-[#E6E1D8] pt-4 text-sm font-medium text-[#161412]">
              <span className="inline-flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#E04F2E]" />
                {formatEventDate(event.eventDate)}
              </span>
              <span className="inline-flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#E04F2E]" />
                {event.venue}
              </span>
              <span className="inline-flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#E04F2E]" />
                {event.holdDurationSeconds / 60}-min checkout lock
              </span>
            </div>
          </div>

          {/* Live Capacity Box */}
          <div className="rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-5">
            <div className="flex items-baseline justify-between border-b border-[#E6E1D8] pb-3.5">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C857B]">
                Flat Entry Pass
              </span>
              <span className="font-mono text-3xl font-bold text-[#161412]">
                {formatINR(event.ticketPricePaise)}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <StatPill
                label="Available"
                value={counts.available}
                color="text-[#15803D]"
              />
              <StatPill
                label="Held"
                value={counts.held}
                color="text-[#B45309]"
              />
              <StatPill
                label="Booked"
                value={counts.booked}
                color="text-[#161412]"
              />
            </div>

            <div className="mt-4">
              <div className="mb-1.5 flex justify-between text-[11px] font-medium text-[#5C574F]">
                <span>Capacity</span>
                <span className="font-mono">
                  {counts.booked}/{counts.total} sold ({soldPct}% locked)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E6E1D8]">
                <div className="flex h-full w-full">
                  <div
                    className="h-full bg-[#161412] transition-all duration-500"
                    style={{ width: `${bookedPct}%` }}
                  />
                  <div
                    className="h-full bg-[#D97706] transition-all duration-500"
                    style={{
                      width: `${Math.max(0, soldPct - bookedPct)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Booking Area */}
      <section className="grid gap-6 lg:grid-cols-[1fr_340px] lg:items-start">
        <div className="editorial-card rounded-2xl p-5 sm:p-7">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E1D8] pb-4">
            <div>
              <h2 className="font-display text-xl font-bold text-[#161412]">
                Select Auditorium Seats
              </h2>
              <p className="text-xs text-[#5C574F]">
                Live inventory syncs every 5 seconds. Maximum{" "}
                {event.maxSeatsPerUser} seats per attendee.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadSnapshot(false)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6CA] bg-white px-3 py-1.5 text-xs font-semibold text-[#161412] transition hover:bg-[#F3EFE8]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#5C574F] ${refreshing ? "animate-spin" : ""}`}
              />
              Refresh Map
            </button>
          </div>

          <SeatMap
            seats={seats}
            selectedLabels={selectedLabels}
            onToggleSeat={handleToggleSeat}
            readonly={Boolean(activeBooking)}
          />
        </div>

        {/* Sticky Reservation Panel */}
        <aside className="editorial-card space-y-5 rounded-2xl p-6 lg:sticky lg:top-24">
          <div>
            <h3 className="font-display text-lg font-bold text-[#161412]">
              Booking Summary
            </h3>
            <p className="mt-1 text-xs text-[#5C574F]">
              Seats are atomically locked for 5 minutes once you proceed to
              checkout.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Selected seats */}
          <div className="rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-4">
            <div className="flex items-center justify-between text-xs font-medium text-[#5C574F]">
              <span>Selected Seats</span>
              <span className="font-mono font-semibold text-[#161412]">
                {selectedLabels.length}/{event.maxSeatsPerUser}
              </span>
            </div>
            {selectedLabels.length > 0 ? (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {selectedLabels.map((label) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() =>
                      setSelectedLabels((prev) =>
                        prev.filter((l) => l !== label)
                      )
                    }
                    className="rounded-md border border-[#F8C9BC] bg-[#FFF1ED] px-2.5 py-1 font-mono text-xs font-semibold text-[#C73E1F] transition hover:border-[#FECDD3] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                    title="Click to remove"
                  >
                    {label} ×
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[#8C857B]">
                Click any available seat on the map, or use Quick Auto-Pick
                below.
              </p>
            )}

            <div className="mt-4 flex items-center justify-between border-t border-[#E6E1D8] pt-3">
              <span className="text-sm font-medium text-[#5C574F]">
                Total Payable
              </span>
              <span className="font-mono text-2xl font-bold text-[#161412]">
                {formatINR(subtotalPaise)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={
              reserving ||
              selectedLabels.length === 0 ||
              Boolean(activeBooking)
            }
            onClick={() => void handleReserve({ seatLabels: selectedLabels })}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#E04F2E] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#C73E1F] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Lock className="h-4 w-4" />
            {reserving
              ? "Locking Seats..."
              : activeBooking
                ? "Complete Active Hold First"
                : user
                  ? `Hold ${selectedLabels.length || ""} Seat${selectedLabels.length === 1 ? "" : "s"} (5 min)`
                  : "Sign In & Reserve"}
          </button>

          {/* Auto-pick best available */}
          <div className="border-t border-[#E6E1D8] pt-4">
            <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#161412]">
              <Zap className="h-3.5 w-3.5 text-[#E04F2E]" />
              Quick Auto-Pick Best Available
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[1, 2].map((qty) => (
                <button
                  key={qty}
                  type="button"
                  disabled={
                    reserving ||
                    counts.available < qty ||
                    Boolean(activeBooking)
                  }
                  onClick={() => void handleReserve({ quantity: qty })}
                  className="rounded-lg border border-[#DDD6CA] bg-white px-3 py-2 text-xs font-semibold text-[#161412] transition hover:border-[#161412] hover:bg-[#F3EFE8] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Auto-pick {qty} ({formatINR(qty * event.ticketPricePaise)})
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-3 text-[11px] text-[#5C574F]">
            <p>• Zero overbooking via PostgreSQL row-level locks.</p>
            <p>• Instant HMAC-signed QR ticket generated per seat.</p>
            <p>• Abandoned holds auto-release after 5 minutes.</p>
          </div>
        </aside>
      </section>
    </div>
  );
}

function StatPill({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="rounded-lg border border-[#E6E1D8] bg-white px-2 py-2.5">
      <div className={`font-mono text-xl font-bold ${color}`}>{value}</div>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#8C857B]">
        {label}
      </div>
    </div>
  );
}
