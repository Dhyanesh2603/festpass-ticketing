"use client";

import type { SeatView } from "@/lib/types";

interface SeatMapProps {
  seats: SeatView[];
  selectedLabels: string[];
  onToggleSeat?: (seat: SeatView) => void;
  readonly?: boolean;
  inspectorMode?: boolean;
  onInspectSeat?: (seat: SeatView) => void;
  inspectedLabel?: string | null;
}

const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

export function SeatMap({
  seats,
  selectedLabels,
  onToggleSeat,
  readonly = false,
  inspectorMode = false,
  onInspectSeat,
  inspectedLabel,
}: SeatMapProps) {
  const byRow = new Map<string, SeatView[]>();
  for (const row of ROWS) byRow.set(row, []);
  for (const seat of seats) {
    byRow.get(seat.rowLabel)?.push(seat);
  }
  for (const row of ROWS) {
    byRow.get(row)?.sort((a, b) => a.seatNumber - b.seatNumber);
  }

  return (
    <div className="w-full">
      {/* Stage indicator */}
      <div className="mb-8 flex flex-col items-center">
        <div className="stage-arc h-10 w-full max-w-lg rounded-t-[100%] border-t-2 border-indigo-400/70" />
        <span className="-mt-6 font-mono text-[11px] font-semibold uppercase tracking-[0.35em] text-indigo-200/90">
          Main Stage
        </span>
      </div>

      {/* Seat rows */}
      <div className="overflow-x-auto pb-2">
        <div className="mx-auto flex min-w-[540px] max-w-2xl flex-col gap-2">
          {ROWS.map((row) => {
            const rowSeats = byRow.get(row) || [];
            const sectionLabel =
              row === "A"
                ? "FRONT ZONE"
                : row === "D"
                  ? "MID ZONE"
                  : row === "H"
                    ? "BALCONY"
                    : null;

            return (
              <div key={row}>
                {sectionLabel && (
                  <div className="mb-1.5 mt-3 flex items-center gap-2 px-1 first:mt-0">
                    <span className="font-mono text-[10px] font-semibold tracking-[0.2em] text-slate-500">
                      {sectionLabel}
                    </span>
                    <div className="h-px flex-1 bg-white/5" />
                  </div>
                )}

                <div className="flex items-center justify-center gap-2">
                  <span className="w-5 text-center font-mono text-xs font-semibold text-slate-500">
                    {row}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {rowSeats.slice(0, 5).map((seat) => (
                      <SeatButton
                        key={seat.id}
                        seat={seat}
                        selected={selectedLabels.includes(seat.seatLabel)}
                        readonly={readonly}
                        inspectorMode={inspectorMode}
                        inspected={inspectedLabel === seat.seatLabel}
                        onClick={() =>
                          inspectorMode
                            ? onInspectSeat?.(seat)
                            : onToggleSeat?.(seat)
                        }
                      />
                    ))}
                  </div>

                  {/* Center aisle */}
                  <div className="w-6 text-center font-mono text-[9px] text-slate-700">
                    {row === "E" ? "AISLE" : ""}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {rowSeats.slice(5, 10).map((seat) => (
                      <SeatButton
                        key={seat.id}
                        seat={seat}
                        selected={selectedLabels.includes(seat.seatLabel)}
                        readonly={readonly}
                        inspectorMode={inspectorMode}
                        inspected={inspectedLabel === seat.seatLabel}
                        onClick={() =>
                          inspectorMode
                            ? onInspectSeat?.(seat)
                            : onToggleSeat?.(seat)
                        }
                      />
                    ))}
                  </div>

                  <span className="w-5 text-center font-mono text-xs font-semibold text-slate-500">
                    {row}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-400">
        <LegendItem swatch="bg-emerald-500/20 border-emerald-400/50" label="Available" />
        {!inspectorMode && (
          <LegendItem swatch="bg-indigo-500 border-indigo-300" label="Selected" />
        )}
        <LegendItem swatch="bg-amber-500/25 border-amber-400/60" label="Held (5m)" />
        {!inspectorMode && (
          <LegendItem swatch="bg-sky-500/35 border-sky-400/70" label="Your Seat" />
        )}
        <LegendItem swatch="bg-slate-800 border-slate-700" label="Booked" />
      </div>
    </div>
  );
}

function SeatButton({
  seat,
  selected,
  readonly,
  inspectorMode,
  inspected,
  onClick,
}: {
  seat: SeatView;
  selected: boolean;
  readonly: boolean;
  inspectorMode: boolean;
  inspected: boolean;
  onClick: () => void;
}) {
  const disabled = inspectorMode
    ? false
    : readonly || seat.status !== "AVAILABLE";

  let styles =
    "bg-emerald-500/15 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30 hover:border-emerald-300 hover:-translate-y-0.5";

  if (selected) {
    styles =
      "bg-indigo-500 border-indigo-200 text-white shadow-lg shadow-indigo-500/40 scale-105";
  } else if (seat.isMine && seat.status === "BOOKED") {
    styles = "bg-sky-500/30 border-sky-400/70 text-sky-100 cursor-not-allowed";
  } else if (seat.isMine && seat.status === "HELD") {
    styles =
      "bg-amber-500/35 border-amber-300/80 text-amber-100 ring-1 ring-amber-300/40 cursor-not-allowed";
  } else if (seat.status === "HELD") {
    styles =
      "bg-amber-500/20 border-amber-400/50 text-amber-200 cursor-not-allowed";
  } else if (seat.status === "BOOKED") {
    styles =
      "bg-slate-800/90 border-slate-700/80 text-slate-500 cursor-not-allowed";
  }

  if (inspectorMode) {
    styles += " cursor-pointer hover:brightness-125";
    if (inspected) {
      styles += " ring-2 ring-white ring-offset-2 ring-offset-[#07090f]";
    }
  }

  const tooltip = inspectorMode
    ? `${seat.seatLabel} · ${seat.status}${seat.holderName ? ` (${seat.holderName})` : ""}`
    : `${seat.seatLabel} · ${seat.section} · ${seat.isMine ? `YOUR ${seat.status}` : seat.status}`;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={tooltip}
      aria-label={tooltip}
      className={`flex h-9 w-10 items-center justify-center rounded-lg border font-mono text-[11px] font-semibold transition-all duration-150 ${styles}`}
    >
      {seat.seatLabel}
    </button>
  );
}

function LegendItem({ swatch, label }: { swatch: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={`inline-block h-3.5 w-4 rounded border ${swatch}`} />
      <span>{label}</span>
    </div>
  );
}
