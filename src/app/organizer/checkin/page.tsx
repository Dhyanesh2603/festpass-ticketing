"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  ScanLine,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { formatDateTime } from "@/lib/format";
import type { CheckInOutcome, TicketView } from "@/lib/types";

interface ScanResult {
  outcome: CheckInOutcome;
  message: string;
  ticket: TicketView | null;
}

interface LogEntry {
  id: string;
  ticketCode: string | null;
  outcome: CheckInOutcome;
  message: string;
  scannedAt: string;
  organizerName: string | null;
}

export default function CheckInScannerPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [inputValue, setInputValue] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const scannerRef = useRef<{
    stop: () => Promise<void>;
    clear: () => void;
  } | null>(null);
  const cooldownRef = useRef(false);

  const loadLogs = useCallback(async () => {
    try {
      const res = await fetch("/api/organizer/overview", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { checkinLogs?: LogEntry[] };
        setLogs(json.checkinLogs || []);
      }
    } catch {
      // ignore transient poll error
    }
  }, []);

  useEffect(() => {
    if (!authLoading) {
      if (!user) {
        router.push("/auth/login?next=/organizer/checkin");
      } else if (user.role === "ORGANIZER") {
        void loadLogs();
      }
    }
  }, [authLoading, user, router, loadLogs]);

  const verifyInput = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      setVerifying(true);
      try {
        const payload = trimmed.includes(".")
          ? { qrToken: trimmed }
          : { ticketCode: trimmed };

        const res = await fetch("/api/organizer/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as ScanResult & { error?: string };
        setLastResult({
          outcome: data.outcome || "NOT_FOUND",
          message: data.message || data.error || "Verification failed.",
          ticket: data.ticket ?? null,
        });
        await loadLogs();
      } finally {
        setVerifying(false);
      }
    },
    [loadLogs]
  );

  async function toggleCamera() {
    setCameraError(null);
    if (cameraActive) {
      try {
        await scannerRef.current?.stop();
        scannerRef.current?.clear();
      } catch {
        // ignore stop errors
      }
      scannerRef.current = null;
      setCameraActive(false);
      return;
    }

    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("qr-reader-region");
      scannerRef.current = scanner;
      setCameraActive(true);

      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          if (cooldownRef.current) return;
          cooldownRef.current = true;
          setInputValue(decodedText);
          void verifyInput(decodedText);
          window.setTimeout(() => {
            cooldownRef.current = false;
          }, 2500);
        },
        () => {
          // frame decode miss — normal
        }
      );
    } catch (err) {
      setCameraActive(false);
      setCameraError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}. Use manual token input below.`
          : "Camera permission denied or unavailable. Use manual token input below."
      );
    }
  }

  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  if (authLoading) {
    return (
      <div className="my-8 h-80 animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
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
          Only event organizers can validate tickets and check attendees in.
        </p>
        <Link
          href="/auth/login"
          className="mt-5 inline-flex rounded-xl bg-[#E04F2E] px-4 py-2 text-sm font-bold text-white hover:bg-[#C73E1F]"
        >
          Sign in as Organizer
        </Link>
      </div>
    );
  }

  const isGranted = lastResult?.outcome === "GRANTED";
  const isDuplicate = lastResult?.outcome === "ALREADY_CHECKED_IN";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E1D8] pb-5">
        <div>
          <Link
            href="/organizer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C574F] hover:text-[#161412]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Organizer Dashboard
          </Link>
          <h1 className="font-display mt-1.5 text-3xl font-bold tracking-tight text-[#161412]">
            Gate 2 QR Check-in Scanner
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void toggleCamera()}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
            cameraActive
              ? "border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6]"
              : "bg-[#161412] text-white hover:bg-[#2C2824]"
          }`}
        >
          {cameraActive ? (
            <>
              <CameraOff className="h-4 w-4" /> Stop Camera
            </>
          ) : (
            <>
              <Camera className="h-4 w-4" /> Start Live Camera
            </>
          )}
        </button>
      </div>

      {/* Prominent Entry Status Banner */}
      {lastResult && (
        <div
          className={`rounded-2xl border-2 p-5 transition-all ${
            isGranted
              ? "border-[#15803D] bg-[#ECFDF3] text-[#14532D]"
              : isDuplicate
                ? "border-[#D97706] bg-[#FFFBEB] text-[#78350F]"
                : "border-[#BE123C] bg-[#FFF1F2] text-[#881337]"
          }`}
        >
          <div className="flex items-start gap-4">
            {isGranted ? (
              <CheckCircle2 className="h-9 w-9 shrink-0 text-[#15803D]" />
            ) : isDuplicate ? (
              <ShieldAlert className="h-9 w-9 shrink-0 text-[#D97706]" />
            ) : (
              <XCircle className="h-9 w-9 shrink-0 text-[#BE123C]" />
            )}
            <div className="space-y-1">
              <span className="font-mono text-xs font-bold uppercase tracking-widest">
                {lastResult.outcome}
              </span>
              <p className="font-display text-lg font-bold">
                {lastResult.message}
              </p>
              {lastResult.ticket && (
                <p className="font-mono text-xs font-medium opacity-85">
                  Seat {lastResult.ticket.seatLabel} ·{" "}
                  {lastResult.ticket.ticketCode} ·{" "}
                  {lastResult.ticket.attendeeName}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Camera + Manual Input */}
        <div className="editorial-card space-y-4 rounded-2xl p-6">
          <h2 className="font-display flex items-center gap-2 text-lg font-bold text-[#161412]">
            <ScanLine className="h-4 w-4 text-[#E04F2E]" />
            Scan or Paste Ticket Pass
          </h2>

          <div
            id="qr-reader-region"
            className={`overflow-hidden rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] ${
              cameraActive ? "min-h-[260px]" : "hidden"
            }`}
          />

          {cameraError && (
            <p className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs font-medium text-[#92400E]">
              {cameraError}
            </p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void verifyInput(inputValue);
            }}
            className="space-y-3"
          >
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161412]">
                Signed QR Token (
                <code className="rounded bg-[#F3EFE8] px-1 py-0.5 font-mono text-[11px] text-[#5C574F]">
                  v1.uuid.sig
                </code>
                ) or Ticket Code (
                <code className="rounded bg-[#F3EFE8] px-1 py-0.5 font-mono text-[11px] text-[#5C574F]">
                  AURA26-A1-XXXXX
                </code>
                )
              </label>
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Paste QR token or ticket code..."
                className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 font-mono text-xs text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
              />
            </div>
            <button
              type="submit"
              disabled={verifying || !inputValue.trim()}
              className="w-full rounded-xl bg-[#E04F2E] py-2.5 text-sm font-bold text-white transition hover:bg-[#C73E1F] disabled:opacity-40"
            >
              {verifying ? "Verifying Signature..." : "Validate & Check In"}
            </button>
          </form>

          <p className="rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-3 text-[11px] leading-relaxed text-[#5C574F]">
            Security note: Every scanned{" "}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[#161412]">
              v1.*
            </code>{" "}
            token is verified with constant-time HMAC-SHA256 before executing an
            atomic{" "}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[#161412]">
              UPDATE tickets WHERE status = &apos;VALID&apos;
            </code>
            , blocking forged passes and simultaneous double-gate scans.
          </p>
        </div>

        {/* Recent Scan Log */}
        <div className="editorial-card rounded-2xl p-6">
          <h2 className="font-display mb-4 text-lg font-bold text-[#161412]">
            Recent Gate Scan Log ({logs.length})
          </h2>
          <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      log.outcome === "GRANTED"
                        ? "border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]"
                        : log.outcome === "ALREADY_CHECKED_IN"
                          ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                          : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
                    }`}
                  >
                    {log.outcome}
                  </span>
                  <span className="font-mono text-[10px] text-[#8C857B]">
                    {formatDateTime(log.scannedAt)}
                  </span>
                </div>
                <p className="mt-1.5 font-medium text-[#161412]">
                  {log.message}
                </p>
                {log.ticketCode && (
                  <p className="mt-0.5 font-mono text-[10px] text-[#8C857B]">
                    {log.ticketCode}
                  </p>
                )}
              </div>
            ))}
            {logs.length === 0 && (
              <p className="text-xs text-[#8C857B]">
                No check-in attempts logged yet.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
