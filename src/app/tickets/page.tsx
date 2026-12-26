"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Printer,
  QrCode,
  RefreshCw,
  Ticket as TicketIcon,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { TicketCard } from "@/components/TicketCard";
import { formatDateTime, formatINR } from "@/lib/format";
import type { BookingView } from "@/lib/types";

export default function MyTicketsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [bookings, setBookings] = useState<BookingView[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/bookings", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/auth/login?next=/tickets");
        return;
      }
      const data = (await res.json()) as { bookings?: BookingView[] };
      setBookings(data.bookings || []);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (!authLoading) {
      if (!user) router.push("/auth/login?next=/tickets");
      else void loadBookings();
    }
  }, [authLoading, user, loadBookings, router]);

  const allTickets = bookings.flatMap((b) => b.tickets || []);

  if (authLoading || loading) {
    return (
      <div className="space-y-4 py-8">
        <div className="h-44 animate-pulse rounded-3xl bg-white/5" />
        <div className="h-44 animate-pulse rounded-3xl bg-white/5" />
      </div>
    );
  }

  return (
    <div className="space-y-8 py-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">
            My Digital Passes
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Present your unique signed QR ticket at Gate 2. Each ticket admits
            exactly one attendee.
          </p>
        </div>
        <div className="no-print flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadBookings()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {allTickets.length > 0 && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Passes
            </button>
          )}
        </div>
      </div>

      {/* Confirmed QR Tickets */}
      {allTickets.length > 0 ? (
        <section className="space-y-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-indigo-300">
            <QrCode className="h-4 w-4" />
            Active QR Tickets ({allTickets.length})
          </h2>
          <div className="grid gap-4">
            {allTickets.map((ticket) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                userName={user?.name}
              />
            ))}
          </div>
        </section>
      ) : (
        <div className="glass-panel rounded-3xl p-10 text-center">
          <TicketIcon className="mx-auto h-10 w-10 text-slate-500" />
          <h2 className="mt-3 text-lg font-semibold text-white">
            No confirmed tickets yet
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Pick your seats for AURA &apos;26 to generate your instant QR pass.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400"
          >
            Browse Available Seats
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Booking History */}
      {bookings.length > 0 && (
        <section className="no-print space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            Booking History ({bookings.length})
          </h2>
          <div className="glass-panel overflow-hidden rounded-3xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-white/10 bg-white/[0.02] text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Ref</th>
                    <th className="px-5 py-3">Seats</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Created</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-white/[0.02]">
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-200">
                        {b.bookingRef}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-indigo-300">
                        {b.seatLabels.join(", ")}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-white">
                        {formatINR(b.amountPaise)}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={b.status} />
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-400">
                        {formatDateTime(b.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          href={`/checkout/${b.id}`}
                          className="text-xs font-semibold text-indigo-300 hover:underline"
                        >
                          {b.status === "PENDING" ? "Complete Payment →" : "Details"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: BookingView["status"] }) {
  const styles: Record<BookingView["status"], string> = {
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
      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${styles[status]}`}
    >
      {status}
    </span>
  );
}
