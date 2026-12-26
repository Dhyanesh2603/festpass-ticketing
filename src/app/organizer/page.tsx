"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Armchair,
  CheckCircle2,
  IndianRupee,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { SeatMap } from "@/components/SeatMap";
import { formatDateTime, formatINR } from "@/lib/format";
import type { BookingStatus, BookingView, SeatView } from "@/lib/types";

interface OverviewData {
  kpis: {
    totalCapacity: number;
    availableSeats: number;
    heldSeats: number;
    bookedSeats: number;
    confirmedRevenuePaise: number;
    totalTickets: number;
    checkedInCount: number;
    refundRequiredCount: number;
  };
  paymentMode: string;
  seats: SeatView[];
  bookings: BookingView[];
  paymentEvents: {
    id: string;
    bookingId: string | null;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    eventType: string;
    source: string;
    payload: Record<string, unknown>;
    createdAt: string;
  }[];
  serverTime: string;
}

export default function OrganizerDashboardPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [inspectedSeat, setInspectedSeat] = useState<SeatView | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/organizer/overview", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/auth/login?next=/organizer");
        return;
      }
      if (res.status === 403) {
        setNotice("Organizer privileges are required to view this dashboard.");
        return;
      }
      const json = (await res.json()) as OverviewData;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (!authLoading) {
      if (!user) {
        router.push("/auth/login?next=/organizer");
      } else if (user.role !== "ORGANIZER") {
        setLoading(false);
      } else {
        void loadOverview();
        const id = window.setInterval(() => void loadOverview(), 8000);
        return () => window.clearInterval(id);
      }
    }
  }, [authLoading, user, loadOverview, router]);

  async function handleSweepHolds() {
    setBusyId("sweep");
    setNotice(null);
    try {
      const res = await fetch("/api/cron/expire-holds", { method: "POST" });
      const json = (await res.json()) as { expiredCount?: number; error?: string };
      if (!res.ok) setNotice(json.error || "Sweep failed.");
      else
        setNotice(
          `Hold sweep complete: reclaimed ${json.expiredCount ?? 0} expired hold(s).`
        );
      await loadOverview();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRefund(bookingId: string) {
    setBusyId(bookingId);
    setNotice(null);
    try {
      const res = await fetch("/api/organizer/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      setNotice(json.message || json.error || "Refund processed.");
      await loadOverview();
    } finally {
      setBusyId(null);
    }
  }

  if (authLoading || loading) {
    return (
      <div className="space-y-6 py-8">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-white/5" />
          ))}
        </div>
        <div className="h-96 animate-pulse rounded-3xl bg-white/5" />
      </div>
    );
  }

  if (!user || user.role !== "ORGANIZER") {
    return (
      <div className="glass-panel mx-auto my-14 max-w-md rounded-3xl p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
        <h1 className="mt-3 text-xl font-bold text-white">Organizer Access Only</h1>
        <p className="mt-2 text-sm text-slate-400">
          Your current account ({user?.email || "guest"}) does not have organizer
          privileges.
        </p>
        <Link
          href="/auth/login"
          className="mt-5 inline-flex items-center justify-center rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white"
        >
          Sign in as Organizer
        </Link>
      </div>
    );
  }

  if (!data) return null;

  const filteredBookings = data.bookings.filter((b) => {
    const matchesStatus = statusFilter === "ALL" || b.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      b.bookingRef.toLowerCase().includes(q) ||
      (b.userEmail || "").toLowerCase().includes(q) ||
      (b.userName || "").toLowerCase().includes(q) ||
      (b.razorpayOrderId || "").toLowerCase().includes(q) ||
      (b.razorpayPaymentId || "").toLowerCase().includes(q) ||
      b.seatLabels.join(" ").toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="space-y-8 py-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="font-mono text-xs uppercase tracking-widest text-amber-300">
            Organizer Control Center
          </span>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
            AURA &apos;26 Operations
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyId === "sweep"}
            onClick={() => void handleSweepHolds()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <Trash2 className="h-3.5 w-3.5 text-amber-300" />
            Sweep Expired Holds
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <Link
            href="/organizer/checkin"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-indigo-500/25 hover:brightness-110"
          >
            <ShieldCheck className="h-4 w-4" />
            Open Gate Scanner
          </Link>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-indigo-400/30 bg-indigo-500/10 px-4 py-3 text-xs font-medium text-indigo-200">
          {notice}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          title="Confirmed Revenue"
          value={formatINR(data.kpis.confirmedRevenuePaise)}
          sub={`${data.kpis.bookedSeats} / ${data.kpis.totalCapacity} seats sold`}
          icon={<IndianRupee className="h-5 w-5 text-emerald-400" />}
        />
        <KpiCard
          title="Live Seat State"
          value={`${data.kpis.availableSeats} free`}
          sub={`${data.kpis.heldSeats} held · ${data.kpis.bookedSeats} booked`}
          icon={<Armchair className="h-5 w-5 text-amber-300" />}
        />
        <KpiCard
          title="Venue Check-ins"
          value={`${data.kpis.checkedInCount} / ${data.kpis.totalTickets}`}
          sub="Verified at Gate 2"
          icon={<CheckCircle2 className="h-5 w-5 text-sky-400" />}
        />
        <KpiCard
          title="Refund Alerts"
          value={String(data.kpis.refundRequiredCount)}
          sub={
            data.kpis.refundRequiredCount > 0
              ? "Action required"
              : "All reconciled"
          }
          icon={
            <AlertTriangle
              className={`h-5 w-5 ${
                data.kpis.refundRequiredCount > 0
                  ? "text-orange-400"
                  : "text-slate-500"
              }`}
            />
          }
        />
      </div>

      {/* Seat Inspector */}
      <section className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="glass-panel rounded-3xl p-6">
          <h2 className="mb-4 text-base font-bold text-white">
            Live Seat Map Inspector
          </h2>
          <SeatMap
            seats={data.seats}
            selectedLabels={[]}
            inspectorMode
            inspectedLabel={inspectedSeat?.seatLabel || null}
            onInspectSeat={(s) => setInspectedSeat(s)}
          />
        </div>
        <div className="glass-panel rounded-3xl p-6">
          <h3 className="text-sm font-bold text-white">Seat Details</h3>
          {inspectedSeat ? (
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-mono text-2xl font-bold text-indigo-300">
                  {inspectedSeat.seatLabel}
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold">
                  {inspectedSeat.status}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Zone: {inspectedSeat.section}
              </p>
              {inspectedSeat.holderName ? (
                <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs">
                  <p className="font-semibold text-white">
                    {inspectedSeat.holderName}
                  </p>
                  <p className="text-slate-400">{inspectedSeat.holderEmail}</p>
                  {inspectedSeat.holdExpiresAt && (
                    <p className="mt-1.5 font-mono text-amber-300">
                      Hold expires: {formatDateTime(inspectedSeat.holdExpiresAt)}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-emerald-300">
                  Ready for booking.
                </p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-400">
              Click any seat in the auditorium map to inspect its reservation
              owner and status.
            </p>
          )}
        </div>
      </section>

      {/* Transactions Table */}
      <section className="glass-panel overflow-hidden rounded-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-5">
          <h2 className="text-base font-bold text-white">
            Transactions &amp; Bookings ({filteredBookings.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search email, ref, seat, payment..."
                className="w-60 rounded-xl border border-white/10 bg-slate-950/70 py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-400"
            >
              <option value="ALL">All Statuses</option>
              <option value="CONFIRMED">CONFIRMED</option>
              <option value="PENDING">PENDING</option>
              <option value="REFUND_REQUIRED">REFUND_REQUIRED</option>
              <option value="REFUNDED">REFUNDED</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="FAILED">FAILED</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 bg-white/[0.02] text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Ref</th>
                <th className="px-4 py-3">Attendee</th>
                <th className="px-4 py-3">Seats</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Payment / Mode</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredBookings.map((b) => (
                <tr key={b.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-mono text-slate-200">
                    {b.bookingRef}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-white">{b.userName}</div>
                    <div className="text-slate-400">{b.userEmail}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-indigo-300">
                    {b.seatLabels.join(", ")}
                  </td>
                  <td className="px-4 py-3 font-mono text-white">
                    {formatINR(b.amountPaise)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={b.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                    <div>{b.razorpayPaymentId || b.razorpayOrderId || "—"}</div>
                    <div className="text-[10px] text-slate-500">
                      {b.paymentVerifiedVia || b.paymentMode}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-400">
                    {formatDateTime(b.updatedAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {b.status === "REFUND_REQUIRED" ? (
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => void handleRefund(b.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-orange-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-orange-400 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Issue Refund
                      </button>
                    ) : b.refundId ? (
                      <span className="font-mono text-[10px] text-sky-300">
                        {b.refundId}
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {filteredBookings.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No matching bookings found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Payment Audit Log */}
      <section className="glass-panel rounded-3xl p-6">
        <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
          <Activity className="h-4 w-4 text-indigo-400" />
          Payment &amp; Hold Audit Stream ({data.paymentEvents.length})
        </h2>
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {data.paymentEvents.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-slate-950/50 px-3.5 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-200">
                  {ev.eventType}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {ev.source}
                </span>
                {ev.razorpayPaymentId && (
                  <span className="font-mono text-[10px] text-emerald-300">
                    {ev.razorpayPaymentId}
                  </span>
                )}
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                {formatDateTime(ev.createdAt)}
              </span>
            </div>
          ))}
          {data.paymentEvents.length === 0 && (
            <p className="text-xs text-slate-500">
              No payment or hold events recorded yet.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  icon,
}: {
  title: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="glass-panel rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-400">{title}</span>
        {icon}
      </div>
      <p className="mt-2 font-mono text-2xl font-bold text-white">{value}</p>
      <p className="mt-1 text-xs text-slate-400">{sub}</p>
    </div>
  );
}

function StatusPill({ status }: { status: BookingStatus }) {
  const styles: Record<BookingStatus, string> = {
    CONFIRMED: "bg-emerald-500/20 text-emerald-300",
    PENDING: "bg-amber-500/20 text-amber-200",
    EXPIRED: "bg-slate-700/70 text-slate-300",
    CANCELLED: "bg-slate-700/70 text-slate-300",
    FAILED: "bg-rose-500/20 text-rose-300",
    REFUND_REQUIRED: "bg-orange-500/25 text-orange-200",
    REFUNDED: "bg-sky-500/20 text-sky-200",
  };
  return (
    <span
      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${styles[status]}`}
    >
      {status}
    </span>
  );
}
