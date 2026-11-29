"use client";

import { addDays, fmtTime, niceDay, shortDay } from "@/lib/shared/dates";
import { cycleStop, EventForm, StopForm } from "../forms";
import { dayTitle, isEvent, stopsOn } from "../model";
import { useStore } from "../store";
import { useModal } from "../ui";

export function WeekView({ week, setWeek, openDay, openView }: { week: string; setWeek: (w: string) => void; openDay: (d: string) => void; openView: (v: "boss" | "dashboard") => void }) {
  const { db } = useStore();
  const modal = useModal();
  return (
    <>
      <div className="datebar">
        <button onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week">‹</button>
        <div className="label">Week of {shortDay(week)}</div>
        <button onClick={() => setWeek(addDays(week, 7))} aria-label="Next week">›</button>
      </div>
      <div className="row no-print" style={{ marginBottom: 10 }}>
        <button className="ghost grow" onClick={() => openView("boss")}>📄 Weekly Overview</button>
        <button className="ghost grow" onClick={() => openView("dashboard")}>📊 Dashboard</button>
      </div>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const d = addDays(week, i);
        const stops = stopsOn(db, d);
        if (i >= 5 && !stops.length) return null;
        return (
          <div key={d} className="card daycard">
            <div className="dhead">
              <b>
                {niceDay(d)}
                {dayTitle(db, d) ? " — " + dayTitle(db, d) : ""}
              </b>
              <span>
                <button className="ghost" onClick={() => modal.open(<StopForm date={d} />)}>＋ Add</button>{" "}
                <button className="ghost" onClick={() => openDay(d)}>Open</button>
              </span>
            </div>
            {stops.length ? (
              stops.map((s) =>
                isEvent(s) ? (
                  <div key={s.id} className="mini" onClick={() => modal.open(<EventForm id={s.id} />)}>
                    <span className="t">{s.time ? fmtTime(s.time) : "—"}</span>
                    <span className="grow muted">
                      {s.activity}
                      {s.notes ? " · " + s.notes : ""}
                    </span>
                  </div>
                ) : (
                  <div key={s.id} className="mini">
                    <span className="t">{s.time ? fmtTime(s.time) : "—"}</span>
                    <span className="grow" onClick={() => modal.open(<StopForm id={s.id} />)} style={{ cursor: "pointer" }}>{s.business}</span>
                    <button className={`chip st-${(s.status || "Planned").replace(" ", "")}`} onClick={() => cycleStop(s)}>
                      {s.status}
                    </button>
                  </div>
                ),
              )
            ) : (
              <div className="muted small">Nothing planned</div>
            )}
          </div>
        );
      })}
    </>
  );
}
