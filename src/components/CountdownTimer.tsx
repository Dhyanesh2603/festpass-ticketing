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
            ? "text-[#BE123C]"
            : urgent
              ? "animate-pulse text-[#B45309]"
              : "text-[#92400E]"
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
      className={`rounded-xl border p-4 ${
        expired
          ? "border-[#FECDD3] bg-[#FFF1F2]"
          : urgent
            ? "border-[#FDE68A] bg-[#FFFBEB]"
            : "border-[#E6E1D8] bg-[#F3EFE8]"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div
          className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${
            expired
              ? "text-[#BE123C]"
              : urgent
                ? "text-[#B45309]"
                : "text-[#5C574F]"
          }`}
        >
          <Clock className={`h-4 w-4 ${urgent ? "animate-pulse" : ""}`} />
          {expired ? "Reservation Expired" : "Seat Hold Expires In"}
        </div>
        <span
          className={`font-mono text-2xl font-bold tracking-tight ${
            expired
              ? "text-[#BE123C]"
              : urgent
                ? "text-[#B45309]"
                : "text-[#161412]"
          }`}
        >
          {expired ? "00:00" : formatCountdown(remainingMs)}
        </span>
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white">
        <div
          className={`h-full transition-all duration-500 ${
            expired
              ? "bg-[#BE123C]"
              : urgent
                ? "bg-[#D97706]"
                : "bg-[#161412]"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
