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
  Sparkles,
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
        dark: "#0f172a",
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
      badgeClass:
        "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
      icon: <Sparkles className="h-3.5 w-3.5" />,
    },
    CHECKED_IN: {
      label: "CHECKED IN",
      badgeClass: "bg-sky-500/20 text-sky-200 border-sky-400/40",
      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    },
    REVOKED: {
      label: "REVOKED",
      badgeClass: "bg-rose-500/20 text-rose-300 border-rose-400/40",
      icon: <ShieldAlert className="h-3.5 w-3.5" />,
    },
  }[ticket.status];

  return (
    <div className="glass-panel relative overflow-hidden rounded-3xl transition hover:border-indigo-400/30">
      {/* Accent bar */}
      <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500" />

      <div className="grid gap-6 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${statusConfig.badgeClass}`}
            >
              {statusConfig.icon}
              {statusConfig.label}
            </span>
            <span className="font-mono text-xs text-slate-400">
              REF: {ticket.bookingRef}
            </span>
          </div>

          <div>
            <h3 className="text-xl font-bold tracking-tight text-white">
              {ticket.eventTitle || "AURA '26 — Mainstage Live Night"}
            </h3>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-300">
              <MapPin className="h-3.5 w-3.5 text-indigo-400" />
              {ticket.eventVenue || "Main Auditorium, Block C (Gate 2 Entry)"}
            </p>
            {ticket.eventDate && (
              <p className="mt-0.5 text-xs text-slate-400">
                {formatEventDate(ticket.eventDate)}
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-white/10 bg-slate-950/50 p-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Seat
              </span>
              <p className="font-mono text-xl font-bold text-indigo-300">
                {ticket.seatLabel}
              </p>
            </div>
            <div className="col-span-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Ticket Holder
              </span>
              <p className="truncate text-sm font-semibold text-white">
                {ticket.attendeeName || userName || "Attendee"}
              </p>
              <p className="font-mono text-[11px] text-slate-400">
                {ticket.ticketCode}
              </p>
            </div>
          </div>

          {ticket.checkedInAt && (
            <p className="text-xs text-sky-300">
              Checked in on {formatDateTime(ticket.checkedInAt)}
            </p>
          )}

          <div className="no-print flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={copyToken}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Token Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Signed QR Token
                </>
              )}
            </button>
            <button
              type="button"
              onClick={downloadQR}
              disabled={!qrUrl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Save QR PNG
            </button>
          </div>
        </div>

        {/* Perforation + QR */}
        <div className="flex flex-col items-center gap-2 sm:border-l sm:border-dashed sm:border-white/15 sm:pl-6">
          <div className="rounded-2xl bg-white p-2.5 shadow-xl shadow-black/40">
            {qrUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrUrl}
                alt={`QR Ticket for seat ${ticket.seatLabel}`}
                className="h-36 w-36 rounded-lg sm:h-40 sm:w-40"
              />
            ) : (
              <div className="h-36 w-36 animate-pulse rounded-lg bg-slate-200 sm:h-40 sm:w-40" />
            )}
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            HMAC-SHA256 Signed Pass
          </span>
        </div>
      </div>
    </div>
  );
}
