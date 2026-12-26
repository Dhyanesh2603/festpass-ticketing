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
  Sparkles,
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
      // Drop any locally selected seats that were grabbed by someone else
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
      <div className="space-y-6 py-8">
        <div className="h-56 animate-pulse rounded-3xl bg-white/5" />
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="h-[520px] animate-pulse rounded-3xl bg-white/5" />
          <div className="h-72 animate-pulse rounded-3xl bg-white/5" />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="glass-panel mx-auto my-12 max-w-lg rounded-3xl p-8 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-rose-400" />
        <h2 className="mt-3 text-lg font-semibold text-white">
          Event unavailable
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          {error || "Please check database connectivity and try again."}
        </p>
        <button
          onClick={() => void loadSnapshot(false)}
          className="mt-5 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400"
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
        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <p className="text-sm font-semibold text-amber-100">
                You have an active 5-minute hold on seat(s){" "}
                <span className="font-mono">
                  {activeBooking.seatLabels.join(", ")}
                </span>
              </p>
              <div className="mt-0.5 flex items-center gap-3 text-xs text-amber-200/80">
                <span>Ref: {activeBooking.bookingRef}</span>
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
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-amber-300"
          >
            Resume Checkout
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Event Hero */}
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6 sm:p-8 lg:p-10">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-12 h-64 w-64 rounded-full bg-fuchsia-500/15 blur-3xl" />

        <div className="relative grid gap-8 lg:grid-cols-[1fr_300px] lg:items-end">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-200">
                <Sparkles className="h-3.5 w-3.5" />
                Headline College Fest Event
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-semibold ${
                  paymentMode === "RAZORPAY_LIVE"
                    ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                    : "border-violet-400/30 bg-violet-500/15 text-violet-200"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {paymentMode === "RAZORPAY_LIVE"
                  ? "Razorpay Test Mode"
                  : "Razorpay Test Mode Simulator"}
              </span>
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
              {event.title}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              {event.description}
            </p>

            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1 text-sm text-slate-200">
              <span className="inline-flex items-center gap-2">
                <Calendar className="h-4 w-4 text-indigo-400" />
                {formatEventDate(event.eventDate)}
              </span>
              <span className="inline-flex items-center gap-2">
                <MapPin className="h-4 w-4 text-indigo-400" />
                {event.venue}
              </span>
              <span className="inline-flex items-center gap-2">
                <Clock className="h-4 w-4 text-indigo-400" />
                {event.holdDurationSeconds / 60}-min checkout lock
              </span>
            </div>
          </div>

          {/* Live Capacity Card */}
          <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Flat Ticket Price
              </span>
              <span className="font-mono text-2xl font-bold text-white">
                {formatINR(event.ticketPricePaise)}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <StatPill
                label="Available"
                value={counts.available}
                color="text-emerald-300"
              />
              <StatPill
                label="Held"
                value={counts.held}
                color="text-amber-300"
              />
              <StatPill
                label="Booked"
                value={counts.booked}
                color="text-slate-300"
              />
            </div>

            <div className="mt-4">
              <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                <span>Occupancy</span>
                <span className="font-mono">
                  {counts.booked}/{counts.total} confirmed ({soldPct}% locked)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div className="flex h-full w-full">
                  <div
                    className="h-full bg-indigo-500 transition-all duration-500"
                    style={{ width: `${bookedPct}%` }}
                  />
                  <div
                    className="h-full bg-amber-400 transition-all duration-500"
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
        <div className="glass-panel rounded-3xl p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">
                Select Your Auditorium Seats
              </h2>
              <p className="text-xs text-slate-400">
                Live availability syncs every 5 seconds. Pick up to{" "}
                {event.maxSeatsPerUser} seats per attendee.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadSnapshot(false)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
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
        <aside className="glass-panel space-y-5 rounded-3xl p-6 lg:sticky lg:top-24">
          <div>
            <h3 className="text-base font-bold text-white">Booking Summary</h3>
            <p className="mt-1 text-xs text-slate-400">
              Seats are atomically locked for 5 minutes as soon as you proceed
              to checkout.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Selected seats */}
          <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Selected Seats</span>
              <span className="font-mono">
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
                    className="rounded-lg bg-indigo-500/25 px-2.5 py-1 font-mono text-xs font-semibold text-indigo-200 ring-1 ring-indigo-400/40 transition hover:bg-rose-500/25 hover:text-rose-200"
                    title="Click to remove"
                  >
                    {label} ×
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">
                Click any green seat on the map, or use Quick Auto-Pick below.
              </p>
            )}

            <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
              <span className="text-sm text-slate-300">Total Payable</span>
              <span className="font-mono text-xl font-bold text-white">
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
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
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
          <div className="border-t border-white/10 pt-4">
            <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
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
                  className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Auto-pick {qty} ({formatINR(qty * event.ticketPricePaise)})
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl bg-white/[0.03] p-3 text-[11px] text-slate-400">
            <p>• Zero overbooking guaranteed via PostgreSQL row locks.</p>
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
    <div className="rounded-xl border border-white/5 bg-white/[0.03] px-2 py-2.5">
      <div className={`font-mono text-xl font-bold ${color}`}>{value}</div>
      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
        {label}
      </div>
    </div>
  );
}
