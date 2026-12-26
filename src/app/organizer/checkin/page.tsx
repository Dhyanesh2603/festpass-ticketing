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

  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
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
    return <div className="my-12 h-80 animate-pulse rounded-3xl bg-white/5" />;
  }

  if (!user || user.role !== "ORGANIZER") {
    return (
      <div className="glass-panel mx-auto my-14 max-w-md rounded-3xl p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
        <h1 className="mt-3 text-xl font-bold text-white">Organizer Access Only</h1>
        <p className="mt-2 text-sm text-slate-400">
          Only event organizers can validate tickets and check attendees in.
        </p>
        <Link
          href="/auth/login"
          className="mt-5 inline-flex rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white"
        >
          Sign in as Organizer
        </Link>
      </div>
    );
  }

  const isGranted = lastResult?.outcome === "GRANTED";
  const isDuplicate = lastResult?.outcome === "ALREADY_CHECKED_IN";

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/organizer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Organizer Dashboard
          </Link>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
            Gate 2 QR Check-in Scanner
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void toggleCamera()}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
            cameraActive
              ? "bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/40 hover:bg-rose-500/30"
              : "bg-indigo-500 text-white shadow-lg shadow-indigo-500/25 hover:bg-indigo-400"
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
          className={`rounded-3xl border p-6 transition-all ${
            isGranted
              ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-100"
              : isDuplicate
                ? "border-amber-400/60 bg-amber-500/15 text-amber-100"
                : "border-rose-500/60 bg-rose-500/15 text-rose-100"
          }`}
        >
          <div className="flex items-start gap-4">
            {isGranted ? (
              <CheckCircle2 className="h-10 w-10 shrink-0 text-emerald-400" />
            ) : isDuplicate ? (
              <ShieldAlert className="h-10 w-10 shrink-0 text-amber-400" />
            ) : (
              <XCircle className="h-10 w-10 shrink-0 text-rose-400" />
            )}
            <div className="space-y-1">
              <span className="font-mono text-xs font-bold uppercase tracking-widest">
                {lastResult.outcome}
              </span>
              <p className="text-lg font-bold">{lastResult.message}</p>
              {lastResult.ticket && (
                <p className="font-mono text-xs opacity-90">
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
        <div className="glass-panel space-y-4 rounded-3xl p-6">
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <ScanLine className="h-4 w-4 text-indigo-400" />
            Scan or Paste Ticket Pass
          </h2>

          <div
            id="qr-reader-region"
            className={`overflow-hidden rounded-2xl border border-white/10 bg-slate-950 ${
              cameraActive ? "min-h-[260px]" : "hidden"
            }`}
          />

          {cameraError && (
            <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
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
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                Signed QR Token (`v1.uuid.sig`) or Ticket Code (`AURA26-A1-XXXXX`)
              </label>
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Paste QR token or ticket code..."
                className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400"
              />
            </div>
            <button
              type="submit"
              disabled={verifying || !inputValue.trim()}
              className="w-full rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 py-2.5 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-40"
            >
              {verifying ? "Verifying Signature..." : "Validate & Check In"}
            </button>
          </form>

          <p className="text-[11px] leading-relaxed text-slate-400">
            Security note: Every scanned `v1.*` token is verified with
            constant-time HMAC-SHA256 before executing an atomic{" "}
            <code className="font-mono text-slate-300">
              UPDATE tickets WHERE status = &apos;VALID&apos;
            </code>
            , blocking forged passes and simultaneous double-gate scans.
          </p>
        </div>

        {/* Recent Scan Log */}
        <div className="glass-panel rounded-3xl p-6">
          <h2 className="mb-4 text-base font-bold text-white">
            Recent Gate Scan Log ({logs.length})
          </h2>
          <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-white/5 bg-slate-950/50 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      log.outcome === "GRANTED"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : log.outcome === "ALREADY_CHECKED_IN"
                          ? "bg-amber-500/20 text-amber-200"
                          : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {log.outcome}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {formatDateTime(log.scannedAt)}
                  </span>
                </div>
                <p className="mt-1.5 text-slate-300">{log.message}</p>
                {log.ticketCode && (
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {log.ticketCode}
                  </p>
                )}
              </div>
            ))}
            {logs.length === 0 && (
              <p className="text-xs text-slate-500">
                No check-in attempts logged yet.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
