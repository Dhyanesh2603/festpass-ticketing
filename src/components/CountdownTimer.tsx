"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock } from "lucide-react";
import { formatCountdown } from "@/lib/format";

interface CountdownTimerProps {
  expiresAt: string;
  serverTime: string;
  onExpire?: () => void;
  compact?: boolean;
}

export function CountdownTimer({
  expiresAt,
  serverTime,
  onExpire,
  compact = false,
}: CountdownTimerProps) {
  // Compute server-client clock skew once so browser clock drift cannot mislead the attendee.
  const skewMs = useMemo(() => {
    return new Date(serverTime).getTime() - Date.now();
  }, [serverTime]);

  const targetMs = useMemo(() => new Date(expiresAt).getTime(), [expiresAt]);

  const [remainingMs, setRemainingMs] = useState<number>(() =>
    Math.max(0, targetMs - (Date.now() + skewMs))
  );

  useEffect(() => {
    let fired = false;
    const tick = () => {
      const next = Math.max(0, targetMs - (Date.now() + skewMs));
      setRemainingMs(next);
      if (next <= 0 && !fired) {
        fired = true;
        onExpire?.();
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [targetMs, skewMs, onExpire]);

  const urgent = remainingMs > 0 && remainingMs <= 60_000;
  const expired = remainingMs <= 0;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1 font-mono text-sm font-bold ${
          expired
            ? "text-rose-400"
            : urgent
              ? "animate-pulse text-amber-300"
              : "text-amber-200"
        }`}
      >
        <Clock className="h-3.5 w-3.5" />
        {expired ? "EXPIRED" : formatCountdown(remainingMs)}
      </span>
    );
  }

  const pct = Math.min(100, Math.max(0, (remainingMs / (300 * 1000)) * 100));

  return (
    <div
      className={`rounded-2xl border p-4 ${
        expired
          ? "border-rose-500/40 bg-rose-500/10"
          : urgent
            ? "border-amber-400/50 bg-amber-500/15"
            : "border-indigo-400/30 bg-indigo-500/10"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Clock
            className={`h-4 w-4 ${
              expired
                ? "text-rose-400"
                : urgent
                  ? "animate-pulse text-amber-300"
                  : "text-indigo-300"
            }`}
          />
          {expired ? "Reservation Expired" : "Seat Hold Expires In"}
        </div>
        <span
          className={`font-mono text-2xl font-bold tracking-tight ${
            expired
              ? "text-rose-300"
              : urgent
                ? "text-amber-300"
                : "text-white"
          }`}
        >
          {expired ? "00:00" : formatCountdown(remainingMs)}
        </span>
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-900/70">
        <div
          className={`h-full transition-all duration-500 ${
            expired
              ? "bg-rose-500"
              : urgent
                ? "bg-amber-400"
                : "bg-gradient-to-r from-indigo-400 to-violet-400"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
