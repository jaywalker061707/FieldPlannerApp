"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { moveTo, ordChanges } from "@/lib/shared/order";
import type { Stop } from "@/lib/shared/types";
import { saveMany, getDb } from "./store";

/** Saves a new route order: only stops whose position changed are written. */
export function saveOrder(ordered: Stop[]) {
  const changes = ordChanges(ordered);
  if (!changes.length) return;
  const db = getDb();
  saveMany(
    "stops",
    changes.map(({ id, ord }) => ({ ...(db.stops.find((s) => s.id === id) as Stop), ord })),
  );
}

export function moveStopTo(list: Stop[], id: string, position1: number) {
  saveOrder(moveTo(list, id, position1 - 1));
}

/**
 * A list you can reorder by pressing the ⠿ handle and dragging (mouse,
 * finger or pen), or by typing a position number into the box on each row.
 */
export function ReorderList({ stops, renderRow }: { stops: Stop[]; renderRow: (s: Stop, handle: ReactNode, pos: ReactNode) => ReactNode }) {
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [drag, setDrag] = useState<{ id: string; from: number; target: number; dy: number } | null>(null);
  const start = useRef<{ y: number; sy: number; mids: number[]; from: number } | null>(null);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>, id: string) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const mids = stops.map((s) => {
      const r = rowRefs.current.get(s.id)?.getBoundingClientRect();
      return r ? r.top + r.height / 2 : 0;
    });
    const from = stops.findIndex((s) => s.id === id);
    start.current = { y: e.clientY, sy: window.scrollY, mids, from };
    setDrag({ id, from, target: from, dy: 0 });
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || !start.current) return;
    const { y, sy, mids, from } = start.current;
    // Distance moved, counting any scrolling since the drag began.
    const moved = e.clientY - y + (window.scrollY - sy);
    const pointer = mids[from] + moved;
    // New position = how many of the other stops sit above the finger.
    const target = mids.filter((m, i) => i !== from && m < pointer).length;
    setDrag({ ...drag, target, dy: moved });
    // Scroll the page when dragging near the top or bottom of the screen.
    if (e.clientY < 80) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - 110) window.scrollBy(0, 12);
  };
  const onUp = () => {
    if (drag && drag.target !== drag.from) saveOrder(moveTo(stops, drag.id, drag.target));
    start.current = null;
    setDrag(null);
  };

  return (
    <>
      {stops.map((s, i) => {
        const handle = (
          <div
            className="handle no-print"
            role="button"
            aria-label={`Drag to reorder ${s.business}`}
            onPointerDown={(e) => onDown(e, s.id)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            ⠿
          </div>
        );
        const pos = <PositionBox key={`${s.id}:${i}`} index={i} count={stops.length} onSet={(p) => moveStopTo(stops, s.id, p)} />;
        const isDragged = drag?.id === s.id;
        const marker = drag && !isDragged && i === drag.target ? (drag.target < drag.from ? "drop-above" : "drop-below") : "";
        return (
          <div
            key={s.id}
            ref={(el) => {
              if (el) rowRefs.current.set(s.id, el);
              else rowRefs.current.delete(s.id);
            }}
            className={marker}
            style={isDragged ? { transform: `translateY(${drag.dy}px)`, position: "relative", zIndex: 5 } : undefined}
          >
            {renderRow(s, handle, pos)}
          </div>
        );
      })}
    </>
  );
}

/** Type 1, 2, 5… and the stop jumps to that spot when you leave the box or press Enter. */
function PositionBox({ index, count, onSet }: { index: number; count: number; onSet: (pos: number) => void }) {
  const [value, setValue] = useState(String(index + 1));
  const commit = () => {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n) || n === index + 1) {
      setValue(String(index + 1));
      return;
    }
    onSet(Math.max(1, Math.min(count, n)));
  };
  return (
    <input
      className="posbox no-print"
      inputMode="numeric"
      aria-label="Stop number"
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 3))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
