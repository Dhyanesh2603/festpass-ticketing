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
  ScanLine,
  Search,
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
      const json = (await res.json()) as {
        expiredCount?: number;
        error?: string;
      };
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
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]"
            />
          ))}
        </div>
        <div className="h-96 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
      </div>
    );
  }

  if (!user || user.role !== "ORGANIZER") {
    return (
      <div className="editorial-card mx-auto my-14 max-w-md rounded-2xl p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-[#B45309]" />
        <h1 className="font-display mt-3 text-xl font-bold text-[#161412]">
          Organizer Access Only
        </h1>
        <p className="mt-2 text-sm text-[#5C574F]">
          Your current account ({user?.email || "guest"}) does not have
          organizer privileges.
        </p>
        <Link
          href="/auth/login"
          className="mt-5 inline-flex items-center justify-center rounded-xl bg-[#E04F2E] px-4 py-2 text-sm font-bold text-white hover:bg-[#C73E1F]"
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
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E1D8] pb-5">
        <div>
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-[#E04F2E]">
            Organizer Control Center
          </span>
          <h1 className="font-display mt-1 text-3xl font-bold tracking-tight text-[#161412]">
            AURA &apos;26 Operations
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyId === "sweep"}
            onClick={() => void handleSweepHolds()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6CA] bg-white px-3.5 py-2 text-xs font-semibold text-[#161412] transition hover:bg-[#F3EFE8]"
          >
            <Trash2 className="h-3.5 w-3.5 text-[#B45309]" />
            Sweep Expired Holds
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6CA] bg-white px-3.5 py-2 text-xs font-semibold text-[#161412] transition hover:bg-[#F3EFE8]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#5C574F]" />
            Refresh
          </button>
          <Link
            href="/organizer/checkin"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E04F2E] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#C73E1F]"
          >
            <ScanLine className="h-4 w-4" />
            Open Gate Scanner
          </Link>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#DDD6CA] bg-[#F3EFE8] px-4 py-3 text-xs font-semibold text-[#161412]">
          {notice}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          title="Confirmed Revenue"
          value={formatINR(data.kpis.confirmedRevenuePaise)}
          sub={`${data.kpis.bookedSeats} / ${data.kpis.totalCapacity} seats sold`}
          icon={<IndianRupee className="h-5 w-5 text-[#15803D]" />}
        />
        <KpiCard
          title="Live Seat State"
          value={`${data.kpis.availableSeats} free`}
          sub={`${data.kpis.heldSeats} held · ${data.kpis.bookedSeats} booked`}
          icon={<Armchair className="h-5 w-5 text-[#B45309]" />}
        />
        <KpiCard
          title="Venue Check-ins"
          value={`${data.kpis.checkedInCount} / ${data.kpis.totalTickets}`}
          sub="Verified at Gate 2"
          icon={<CheckCircle2 className="h-5 w-5 text-[#0F766E]" />}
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
                  ? "text-[#C2410C]"
                  : "text-[#A8A095]"
              }`}
            />
          }
        />
      </div>

      {/* Seat Inspector */}
      <section className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="editorial-card rounded-2xl p-6">
          <h2 className="font-display mb-4 text-lg font-bold text-[#161412]">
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
        <div className="editorial-card rounded-2xl p-6">
          <h3 className="font-display text-base font-bold text-[#161412]">
            Seat Details
          </h3>
          {inspectedSeat ? (
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between border-b border-[#E6E1D8] pb-3">
                <span className="font-mono text-2xl font-bold text-[#E04F2E]">
                  {inspectedSeat.seatLabel}
                </span>
                <span className="rounded-md border border-[#DDD6CA] bg-[#F3EFE8] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#161412]">
                  {inspectedSeat.status}
                </span>
              </div>
              <p className="text-xs font-medium text-[#5C574F]">
                Zone: {inspectedSeat.section}
              </p>
              {inspectedSeat.holderName ? (
                <div className="rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-3.5 text-xs">
                  <p className="font-bold text-[#161412]">
                    {inspectedSeat.holderName}
                  </p>
                  <p className="text-[#5C574F]">{inspectedSeat.holderEmail}</p>
                  {inspectedSeat.holdExpiresAt && (
                    <p className="mt-1.5 font-mono font-semibold text-[#B45309]">
                      Hold expires:{" "}
                      {formatDateTime(inspectedSeat.holdExpiresAt)}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs font-semibold text-[#15803D]">
                  Available for booking.
                </p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-[#5C574F]">
              Click any seat in the auditorium map to inspect its reservation
              owner and live status.
            </p>
          )}
        </div>
      </section>

      {/* Transactions Table */}
      <section className="editorial-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E1D8] p-5">
          <h2 className="font-display text-lg font-bold text-[#161412]">
            Transactions &amp; Bookings ({filteredBookings.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8C857B]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search email, ref, seat, payment..."
                className="w-60 rounded-lg border border-[#DDD6CA] bg-white py-2 pl-8 pr-3 text-xs text-[#161412] placeholder-[#A8A095] outline-none focus:border-[#161412]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-[#DDD6CA] bg-white px-3 py-2 text-xs font-medium text-[#161412] outline-none focus:border-[#161412]"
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
            <thead className="border-b border-[#E6E1D8] bg-[#FAF8F5] text-[10px] font-semibold uppercase tracking-wider text-[#8C857B]">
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
            <tbody className="divide-y divide-[#E6E1D8]">
              {filteredBookings.map((b) => (
                <tr key={b.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3 font-mono font-semibold text-[#161412]">
                    {b.bookingRef}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#161412]">
                      {b.userName}
                    </div>
                    <div className="text-[#5C574F]">{b.userEmail}</div>
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-[#E04F2E]">
                    {b.seatLabels.join(", ")}
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-[#161412]">
                    {formatINR(b.amountPaise)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={b.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[#5C574F]">
                    <div>{b.razorpayPaymentId || b.razorpayOrderId || "—"}</div>
                    <div className="text-[10px] text-[#8C857B]">
                      {b.paymentVerifiedVia || b.paymentMode}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[#5C574F]">
                    {formatDateTime(b.updatedAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {b.status === "REFUND_REQUIRED" ? (
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => void handleRefund(b.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#E04F2E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#C73E1F] disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Issue Refund
                      </button>
                    ) : b.refundId ? (
                      <span className="font-mono text-[10px] font-semibold text-[#0F766E]">
                        {b.refundId}
                      </span>
                    ) : (
                      <span className="text-[#B5AEA2]">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {filteredBookings.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-8 text-center text-[#8C857B]"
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
      <section className="editorial-card rounded-2xl p-6">
        <h2 className="font-display mb-4 flex items-center gap-2 text-lg font-bold text-[#161412]">
          <Activity className="h-4 w-4 text-[#E04F2E]" />
          Payment &amp; Hold Audit Stream ({data.paymentEvents.length})
        </h2>
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {data.paymentEvents.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E1D8] bg-[#FAF8F5] px-3.5 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-[#DDD6CA] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#161412]">
                  {ev.eventType}
                </span>
                <span className="font-mono text-[10px] text-[#8C857B]">
                  {ev.source}
                </span>
                {ev.razorpayPaymentId && (
                  <span className="font-mono text-[10px] font-semibold text-[#15803D]">
                    {ev.razorpayPaymentId}
                  </span>
                )}
              </div>
              <span className="font-mono text-[10px] text-[#8C857B]">
                {formatDateTime(ev.createdAt)}
              </span>
            </div>
          ))}
          {data.paymentEvents.length === 0 && (
            <p className="text-xs text-[#8C857B]">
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
    <div className="editorial-card rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#5C574F]">{title}</span>
        {icon}
      </div>
      <p className="mt-2 font-mono text-2xl font-bold text-[#161412]">
        {value}
      </p>
      <p className="mt-1 text-xs text-[#8C857B]">{sub}</p>
    </div>
  );
}

function StatusPill({ status }: { status: BookingStatus }) {
  const styles: Record<BookingStatus, string> = {
    CONFIRMED: "border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]",
    PENDING: "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
    EXPIRED: "border-[#DDD6CA] bg-[#F3EFE8] text-[#5C574F]",
    CANCELLED: "border-[#DDD6CA] bg-[#F3EFE8] text-[#5C574F]",
    FAILED: "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
    REFUND_REQUIRED: "border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]",
    REFUNDED: "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]",
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${styles[status]}`}
    >
      {status}
    </span>
  );
}
