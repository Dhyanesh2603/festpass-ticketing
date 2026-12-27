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
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
        <div className="h-44 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E1D8] pb-5">
        <div>
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-[#E04F2E]">
            Attendee Wallet
          </span>
          <h1 className="font-display mt-1 text-3xl font-bold tracking-tight text-[#161412]">
            My Digital Passes
          </h1>
          <p className="mt-1 text-sm text-[#5C574F]">
            Present your unique signed QR ticket at Gate 2. Each pass admits
            exactly one attendee.
          </p>
        </div>
        <div className="no-print flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadBookings()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6CA] bg-white px-3 py-2 text-xs font-semibold text-[#161412] hover:bg-[#F3EFE8]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#5C574F]" />
            Refresh
          </button>
          {allTickets.length > 0 && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#161412] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2C2824]"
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
          <h2 className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#5C574F]">
            <QrCode className="h-4 w-4 text-[#E04F2E]" />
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
        <div className="editorial-card rounded-2xl p-10 text-center">
          <TicketIcon className="mx-auto h-10 w-10 text-[#A8A095]" />
          <h2 className="font-display mt-3 text-lg font-bold text-[#161412]">
            No confirmed tickets yet
          </h2>
          <p className="mt-1 text-sm text-[#5C574F]">
            Pick your seats for AURA &apos;26 to generate your instant QR pass.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#E04F2E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#C73E1F]"
          >
            Browse Available Seats
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Booking History */}
      {bookings.length > 0 && (
        <section className="no-print space-y-3">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#5C574F]">
            Booking History ({bookings.length})
          </h2>
          <div className="editorial-card overflow-hidden rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E6E1D8] bg-[#FAF8F5] text-[11px] font-semibold uppercase tracking-wider text-[#8C857B]">
                  <tr>
                    <th className="px-5 py-3">Ref</th>
                    <th className="px-5 py-3">Seats</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Created</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E1D8]">
                  {bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-[#FAF8F5]">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#161412]">
                        {b.bookingRef}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs font-bold text-[#E04F2E]">
                        {b.seatLabels.join(", ")}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#161412]">
                        {formatINR(b.amountPaise)}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={b.status} />
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#5C574F]">
                        {formatDateTime(b.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          href={`/checkout/${b.id}`}
                          className="text-xs font-semibold text-[#E04F2E] hover:underline"
                        >
                          {b.status === "PENDING"
                            ? "Complete Payment →"
                            : "Details"}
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
      className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${styles[status]}`}
    >
      {status}
    </span>
  );
}
