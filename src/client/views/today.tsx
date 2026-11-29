"use client";

import { useState, type ReactNode } from "react";
import { mapUrl } from "@/lib/shared/address";
import { addDays, fmtTime, niceDay, slotTimes, todayStr } from "@/lib/shared/dates";
import { applyOrder, mapsDirectionsUrl, splitIntoLegs } from "@/lib/shared/route";
import { customerFiles } from "@/lib/shared/timeline";
import type { Stop } from "@/lib/shared/types";
import { CustomerFiles } from "../files";
import { DayEmail, EventForm, QuickNote, SlotMenu, StopForm, setDayTitle, setVisited, togglePriority } from "../forms";
import { custById, dayBizs, dayTitle, isEvent, settings, stopAddr, stopsOn } from "../model";
import { ReorderList, saveOrder } from "../reorder";
import { getDb, useStore } from "../store";
import { ModalTitle, useModal } from "../ui";

export function TodayView({ day, go }: { day: string; go: (day: string) => void }) {
  const { db } = useStore();
  const modal = useModal();
  const all = stopsOn(db, day);
  const bizs = dayBizs(db, day);
  const visited = bizs.filter((s) => s.status === "Done");
  const priLeft = bizs.filter((s) => s.priority && s.status !== "Done");
  const times = slotTimes();
  const offGrid = all.filter((s) => s.time && !times.includes(s.time));
  const entry = (s: Stop) =>
    isEvent(s) ? (
      <button key={s.id} className="evt" onClick={(e) => { e.stopPropagation(); modal.open(<EventForm id={s.id} />); }}>
        {s.activity}
        {s.notes ? " · " + s.notes : ""}
      </button>
    ) : (
      <button key={s.id} className="evt biz" onClick={(e) => { e.stopPropagation(); modal.open(<StopForm id={s.id} />); }}>
        {s.status === "Done" ? "✓ " : ""}
        {s.business}
      </button>
    );

  return (
    <>
      <div className="datebar">
        <button onClick={() => go(addDays(day, -1))} aria-label="Previous day">‹</button>
        <div className="label">
          {niceDay(day)}
          {day !== todayStr() && (
            <>
              {" "}
              <a href="#" className="small" style={{ color: "var(--teal)" }} onClick={(e) => { e.preventDefault(); go(todayStr()); }}>
                (go to today)
              </a>
            </>
          )}
        </div>
        <button onClick={() => go(addDays(day, 1))} aria-label="Next day">›</button>
      </div>
      <input
        key={day + dayTitle(db, day)}
        defaultValue={dayTitle(db, day)}
        placeholder="Territory / focus (optional)"
        onBlur={(e) => e.target.value.trim() !== dayTitle(db, day) && setDayTitle(day, e.target.value)}
        style={{ marginBottom: 10, textAlign: "center", fontWeight: 700, color: "var(--navy)" }}
      />
      <div className="card" style={{ padding: "4px 8px" }}>
        {times.map((t) => (
          <div key={t} className="slot" onClick={() => modal.open(<SlotMenu date={day} time={t} />)}>
            <span className="slott">{fmtTime(t)}</span>
            <span className="slotc">{all.filter((s) => s.time === t).map(entry)}</span>
          </div>
        ))}
        {offGrid.map((s) => (
          <div key={s.id} className="slot">
            <span className="slott">{fmtTime(s.time)}</span>
            <span className="slotc">{entry(s)}</span>
          </div>
        ))}
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <h3 className="grow">
          Businesses <span className="badge">{visited.length} of {bizs.length} visited</span>
        </h3>
        {bizs.length > 0 && (
          <>
            <button className="ghost" style={{ flex: "none" }} onClick={() => modal.open(<RoutePlanner day={day} />)}>
              🧭 Route
            </button>
            <button className="ghost" style={{ flex: "none" }} onClick={() => modal.open(<DayEmail date={day} />)}>
              ✉ Email
            </button>
          </>
        )}
      </div>
      <div className="card">
        {bizs.length ? (
          <ReorderList stops={bizs} renderRow={(s, handle, pos) => <BizRow s={s} handle={handle} pos={pos} />} />
        ) : (
          <div className="empty">
            No businesses on the list yet.
            <br />
            Tap ＋ to add the places you want to hit today.
          </div>
        )}
      </div>
      {priLeft.length > 0 && (
        <div className="notice">
          ⭐ Priority stops not visited yet: <b>{priLeft.map((s) => s.business).join(", ")}</b>
        </div>
      )}
    </>
  );
}

function BizRow({ s, handle, pos }: { s: Stop; handle: ReactNode; pos: ReactNode }) {
  const { db } = useStore();
  const modal = useModal();
  const c = custById(db, s.customerId);
  const addr = stopAddr(db, s);
  const done = s.status === "Done";
  return (
    <div className={`bizrow ${done ? "done" : ""} ${s.priority ? "pri" : ""}`}>
      {handle}
      {pos}
      <input type="checkbox" checked={done} onChange={(e) => setVisited(s, e.target.checked)} aria-label="Visited" />
      <div className="grow" onClick={() => modal.open(<StopForm id={s.id} />)} style={{ cursor: "pointer" }}>
        <div className="bname">
          {s.priority ? "⭐ " : ""}
          {s.business}
          {s.unplanned && <span className="badge"> Unplanned</span>}
        </div>
        <div className="muted small">
          {s.activity || ""}
          {s.time ? " · " + fmtTime(s.time) : ""}
          {c?.contact ? " · 👤 " + c.contact : ""}
          {addr ? " · " + addr : ""}
          {s.notes ? " · " + s.notes : ""}
        </div>
      </div>
      <div className="links" style={{ whiteSpace: "nowrap" }}>
        <a href="#" onClick={(e) => { e.preventDefault(); togglePriority(s); }} style={s.priority ? undefined : { filter: "grayscale(1)", opacity: 0.5 }} aria-label="Priority">⭐</a>
        <a href="#" onClick={(e) => { e.preventDefault(); modal.open(<QuickNote id={s.id} />); }} aria-label="Note">📝</a>
        <a href={mapUrl(addr || s.business || "")} target="_blank" rel="noopener" aria-label="Map">🧭</a>
        {c && (customerFiles(c).length > 0 || c.billLink) && (
          <a href="#" onClick={(e) => { e.preventDefault(); modal.open(<CustomerFiles customerId={c.id} />); }} aria-label="Files">📎</a>
        )}
        {c?.email && <a href={`mailto:${c.email}`} aria-label="Email">✉️</a>}
        {c?.phone && <a href={`tel:${c.phone}`} aria-label="Call">📞</a>}
      </div>
    </div>
  );
}

/**
 * Route: "Suggest route order" asks Google for the best driving order
 * (you can still drag afterwards), and the day opens in Google Maps as
 * legs of up to 10 stops, each starting where the last one ended.
 */
function RoutePlanner({ day }: { day: string }) {
  const { db } = useStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [onlyLeft, setOnlyLeft] = useState(true);
  const cfg = settings(db);
  const bizs = dayBizs(db, day);
  const list = onlyLeft && bizs.some((s) => s.status !== "Done") ? bizs.filter((s) => s.status !== "Done") : bizs;
  const withAddr = list.filter((s) => stopAddr(db, s));
  const noAddr = list.filter((s) => !stopAddr(db, s));
  const places = [
    ...(cfg.startAddress ? [cfg.startAddress] : []),
    ...list.map((s) => stopAddr(db, s) || s.business || ""),
    ...(cfg.endAddress || cfg.startAddress ? [cfg.endAddress || cfg.startAddress!] : []),
  ].filter(Boolean);
  const legs = splitIntoLegs(places);

  const suggest = async () => {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/route-order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          stops: withAddr.map((s) => ({ id: s.id, address: stopAddr(getDb(), s) })),
          start: cfg.startAddress || undefined,
          end: cfg.endAddress || undefined,
        }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "Couldn't order the route.");
      // Reordered stops take the slots those stops had; done and address-less stops stay put.
      const all = dayBizs(getDb(), day);
      const movingIds = new Set(withAddr.map((s) => s.id));
      const ordered = applyOrder(withAddr, json.orderedIds);
      let k = 0;
      const merged = all.map((s) => (movingIds.has(s.id) ? ordered[k++] : s));
      saveOrder(merged);
      const miles = json.meters ? ` About ${Math.round(json.meters / 1609)} miles` : "";
      const mins = json.seconds ? `${miles ? "," : " About"} ${Math.round(json.seconds / 60)} minutes of driving.` : miles ? "." : "";
      setMessage("Done. Stops are in driving order." + miles + mins);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn't order the route. Check your connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalTitle>Route for {niceDay(day)}</ModalTitle>
      <label style={{ display: "flex", alignItems: "center", gap: 8, textTransform: "none" }}>
        <input type="checkbox" style={{ width: "auto" }} checked={onlyLeft} onChange={(e) => setOnlyLeft(e.target.checked)} /> Only stops not visited yet
      </label>
      <button className="primary" disabled={busy || withAddr.length < 2} onClick={suggest}>
        {busy ? "Working out the best order…" : `✨ Suggest route order (${withAddr.length} stops)`}
      </button>
      {message && <p className="small" style={{ marginTop: 8 }}>{message}</p>}
      {noAddr.length > 0 && (
        <p className="small muted" style={{ marginTop: 8 }}>
          No address, so left where they are: {noAddr.map((s) => s.business).join(", ")}
        </p>
      )}
      <p className="small muted" style={{ marginTop: 8 }}>
        {cfg.startAddress ? `Starts and ends at ${cfg.startAddress}${cfg.endAddress ? ` / ${cfg.endAddress}` : ""}.` : "Starts at your first stop. Set a home or office address under More, Settings."}
      </p>
      <h3>Open in Google Maps</h3>
      <div className="legs">
        {legs.length === 0 && <div className="muted small">No stops yet.</div>}
        {legs.map((leg, i) => (
          <a key={i} className="ghost" style={{ display: "block", textAlign: "center", border: "1px solid var(--line)", borderRadius: 10, padding: 10, color: "var(--navy)", textDecoration: "none" }} href={mapsDirectionsUrl(leg)} target="_blank" rel="noopener">
            🧭 {legs.length > 1 ? `Leg ${i + 1}: ` : ""}
            {leg.length} stops
            {legs.length > 1 ? ` (${shortPlace(leg[0])} → ${shortPlace(leg[leg.length - 1])})` : ""}
          </a>
        ))}
      </div>
      {legs.length > 1 && <p className="small muted">Google Maps takes up to 10 stops per route, so the day is split. Each leg starts where the last one ended.</p>}
    </>
  );
}

const shortPlace = (p: string) => (p.length > 22 ? p.slice(0, 20) + "…" : p);
