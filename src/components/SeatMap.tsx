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
      {/* Architectural Main Stage bar */}
      <div className="mb-8 flex flex-col items-center">
        <div className="stage-bar flex h-10 w-full max-w-lg items-center justify-center rounded-b-lg">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.35em] text-[#161412]">
            Main Stage
          </span>
        </div>
        <span className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-[#8C857B]">
          All seats face front · ₹199 flat tier
        </span>
      </div>

      {/* Seat rows */}
      <div className="overflow-x-auto pb-2">
        <div className="mx-auto flex min-w-[540px] max-w-2xl flex-col gap-2">
          {ROWS.map((row) => {
            const rowSeats = byRow.get(row) || [];
            const sectionLabel =
              row === "A"
                ? "FRONT ZONE · ROWS A–C"
                : row === "D"
                  ? "MID ZONE · ROWS D–G"
                  : row === "H"
                    ? "BALCONY · ROWS H–J"
                    : null;

            return (
              <div key={row}>
                {sectionLabel && (
                  <div className="mb-2 mt-4 flex items-center gap-3 px-1 first:mt-0">
                    <span className="font-mono text-[10px] font-semibold tracking-[0.2em] text-[#8C857B]">
                      {sectionLabel}
                    </span>
                    <div className="h-px flex-1 bg-[#E6E1D8]" />
                  </div>
                )}

                <div className="flex items-center justify-center gap-2">
                  <span className="w-5 text-center font-mono text-xs font-semibold text-[#8C857B]">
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
                  <div className="flex w-9 items-center justify-center font-mono text-[9px] font-medium tracking-widest text-[#B5AEA2]">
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

                  <span className="w-5 text-center font-mono text-xs font-semibold text-[#8C857B]">
                    {row}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-[#E6E1D8] pt-5 text-xs font-medium text-[#5C574F]">
        <LegendItem
          swatch="bg-white border-[#86EFAC] ring-1 ring-inset ring-[#15803D]/10"
          label="Available"
        />
        {!inspectorMode && (
          <LegendItem swatch="bg-[#E04F2E] border-[#C73E1F]" label="Selected" />
        )}
        <LegendItem swatch="bg-[#FFFBEB] border-[#F59E0B]" label="Held (5m)" />
        {!inspectorMode && (
          <LegendItem swatch="bg-[#F0FDFA] border-[#0F766E]" label="Your Seat" />
        )}
        <LegendItem swatch="bg-[#EAE5DC] border-[#D6CFC3]" label="Booked" />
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
    "bg-white border-[#86EFAC] text-[#15803D] hover:bg-[#ECFDF3] hover:border-[#15803D] hover:-translate-y-0.5 shadow-[0_1px_0_rgba(21,128,61,0.15)]";

  if (selected) {
    styles =
      "bg-[#E04F2E] border-[#C73E1F] text-white -translate-y-0.5 shadow-sm";
  } else if (seat.isMine && seat.status === "BOOKED") {
    styles =
      "bg-[#F0FDFA] border-[#0F766E] text-[#0F766E] cursor-not-allowed";
  } else if (seat.isMine && seat.status === "HELD") {
    styles =
      "bg-[#FFF1ED] border-[#E04F2E] text-[#C73E1F] ring-1 ring-[#E04F2E]/30 cursor-not-allowed";
  } else if (seat.status === "HELD") {
    styles =
      "bg-[#FFFBEB] border-[#F59E0B] text-[#B45309] cursor-not-allowed";
  } else if (seat.status === "BOOKED") {
    styles =
      "bg-[#EAE5DC] border-[#D6CFC3] text-[#9A9286] cursor-not-allowed";
  }

  if (inspectorMode) {
    styles += " cursor-pointer hover:brightness-95";
    if (inspected) {
      styles += " ring-2 ring-[#161412] ring-offset-2 ring-offset-white";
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
      className={`flex h-9 w-10 items-center justify-center rounded-md border font-mono text-[11px] font-semibold transition-all duration-150 ${styles}`}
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
