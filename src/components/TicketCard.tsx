"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  MapPin,
  ShieldAlert,
  Ticket,
} from "lucide-react";
import { formatDateTime, formatEventDate } from "@/lib/format";
import type { TicketView } from "@/lib/types";

interface TicketCardProps {
  ticket: TicketView;
  userName?: string;
}

export function TicketCard({ ticket, userName }: TicketCardProps) {
  const [qrUrl, setQrUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(ticket.qrToken, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#161412",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch((err) => {
        console.error("QR generation failed:", err);
      });
    return () => {
      active = false;
    };
  }, [ticket.qrToken]);

  async function copyToken() {
    await navigator.clipboard.writeText(ticket.qrToken);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function downloadQR() {
    if (!qrUrl) return;
    const link = document.createElement("a");
    link.href = qrUrl;
    link.download = `${ticket.ticketCode}.png`;
    link.click();
  }

  const statusConfig = {
    VALID: {
      label: "VALID FOR ENTRY",
      badgeClass: "bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]",
      icon: <Ticket className="h-3.5 w-3.5" />,
    },
    CHECKED_IN: {
      label: "CHECKED IN",
      badgeClass: "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]",
      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    },
    REVOKED: {
      label: "REVOKED",
      badgeClass: "bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]",
      icon: <ShieldAlert className="h-3.5 w-3.5" />,
    },
  }[ticket.status];

  return (
    <article className="editorial-card relative overflow-hidden rounded-2xl transition hover:border-[#D6CFC3]">
      {/* Solid vermilion stub top stripe */}
      <div className="h-1.5 w-full bg-[#E04F2E]" />

      <div className="grid gap-6 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${statusConfig.badgeClass}`}
            >
              {statusConfig.icon}
              {statusConfig.label}
            </span>
            <span className="font-mono text-xs text-[#8C857B]">
              REF: {ticket.bookingRef}
            </span>
          </div>

          <div>
            <h3 className="font-display text-xl font-bold tracking-tight text-[#161412]">
              {ticket.eventTitle || "AURA '26 — Mainstage Live Night"}
            </h3>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-[#5C574F]">
              <MapPin className="h-3.5 w-3.5 text-[#E04F2E]" />
              {ticket.eventVenue || "Main Auditorium, Block C (Gate 2 Entry)"}
            </p>
            {ticket.eventDate && (
              <p className="mt-0.5 text-xs text-[#8C857B]">
                {formatEventDate(ticket.eventDate)}
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-3.5">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8C857B]">
                Seat
              </span>
              <p className="font-mono text-2xl font-bold text-[#E04F2E]">
                {ticket.seatLabel}
              </p>
            </div>
            <div className="col-span-2 flex flex-col justify-center">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8C857B]">
                Ticket Holder
              </span>
              <p className="truncate text-sm font-bold text-[#161412]">
                {ticket.attendeeName || userName || "Attendee"}
              </p>
              <p className="font-mono text-[11px] text-[#5C574F]">
                {ticket.ticketCode}
              </p>
            </div>
          </div>

          {ticket.checkedInAt && (
            <p className="text-xs font-medium text-[#0F766E]">
              Checked in on {formatDateTime(ticket.checkedInAt)}
            </p>
          )}

          <div className="no-print flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={copyToken}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6CA] bg-white px-3 py-1.5 text-xs font-semibold text-[#161412] transition hover:bg-[#F3EFE8]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#15803D]" />
                  Token Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#5C574F]" />
                  Copy Signed QR Token
                </>
              )}
            </button>
            <button
              type="button"
              onClick={downloadQR}
              disabled={!qrUrl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6CA] bg-white px-3 py-1.5 text-xs font-semibold text-[#161412] transition hover:bg-[#F3EFE8] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#5C574F]" />
              Save QR PNG
            </button>
          </div>
        </div>

        {/* Perforation + QR stub */}
        <div className="relative flex flex-col items-center gap-2 sm:border-l sm:border-dashed sm:border-[#D6CFC3] sm:pl-7">
          <div className="ticket-notch-top -top-10 -left-[10px] hidden sm:block" />
          <div className="ticket-notch-bottom -bottom-10 -left-[10px] hidden sm:block" />
          <div className="rounded-xl border border-[#E6E1D8] bg-white p-2.5">
            {qrUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrUrl}
                alt={`QR Ticket for seat ${ticket.seatLabel}`}
                className="h-36 w-36 rounded sm:h-40 sm:w-40"
              />
            ) : (
              <div className="h-36 w-36 animate-pulse rounded bg-[#F3EFE8] sm:h-40 sm:w-40" />
            )}
          </div>
          <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#8C857B]">
            HMAC-SHA256 Signed Pass
          </span>
        </div>
      </div>
    </article>
  );
}
