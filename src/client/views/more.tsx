"use client";

import { useEffect, useState } from "react";
import { addDays, fmtTime, niceDay, parseDate, shortDay } from "@/lib/shared/dates";
import { icsCalendar, icsEvent } from "@/lib/shared/ics";
import { mergeLists } from "@/lib/shared/merge";
import { COLLECTIONS, type BaseRecord, type Settings } from "@/lib/shared/types";
import { dayBizs, dayTitle, isEvent, live, openActions, settings, stopAddr, stopsOn } from "../model";
import { forgetThisDevice, getDb, importRecords, save, syncNow, useStore } from "../store";
import { download } from "../ui";

export function MoreView({ open }: { open: (v: "dashboard" | "boss" | "settings") => void }) {
  return (
    <>
      <div className="morelist">
        <button onClick={() => open("dashboard")}><span className="ico">📊</span>Dashboard</button>
        <button onClick={() => open("boss")}><span className="ico">📄</span>Weekly Overview</button>
        <button onClick={() => open("settings")}><span className="ico">⚙️</span>Settings & Sync</button>
      </div>
      <h3>About</h3>
      <div className="card small muted">
        BeeLine Field Planner: your customers, week plan, visit history and action items in one place. Works with no signal, and every change syncs to
        your other devices on its own.
      </div>
    </>
  );
}

function WeekBar({ week, setWeek }: { week: string; setWeek: (w: string) => void }) {
  return (
    <div className="datebar no-print">
      <button onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week">‹</button>
      <div className="label">Week of {shortDay(week)}</div>
      <button onClick={() => setWeek(addDays(week, 7))} aria-label="Next week">›</button>
    </div>
  );
}

export function DashboardView({ week, setWeek }: { week: string; setWeek: (w: string) => void }) {
  const { db } = useStore();
  const stops = live(db.stops).filter((s) => s.date >= week && s.date <= addDays(week, 6) && !isEvent(s));
  const acts = openActions(db);
  const k = [
    [stops.length, "Stops planned"],
    [stops.filter((s) => s.status === "Done").length, "Stops done"],
    [stops.filter((s) => s.unplanned).length, "Unplanned"],
    [acts.length, "Open actions"],
  ] as const;
  return (
    <>
      <WeekBar week={week} setWeek={setWeek} />
      <div className="kpis">
        {k.map(([n, l]) => (
          <div key={l} className="kpi"><div className="n">{n}</div><div className="l">{l}</div></div>
        ))}
      </div>
      <h3>Open action items</h3>
      {acts.slice(0, 8).map((a) => (
        <div key={a.id} className="mini"><span className="grow">{a.desc}</span><span className={`pr-${a.priority} small`}>{a.priority}</span></div>
      ))}
      {!acts.length && <div className="muted small">None 🎉</div>}
    </>
  );
}

export function BossView({ week, setWeek }: { week: string; setWeek: (w: string) => void }) {
  const { db } = useStore();
  const weekIcs = () => {
    const l = live(db.stops).filter((s) => !isEvent(s) && s.date >= week && s.date <= addDays(week, 4) && s.time).sort((a, b) => (a.date + a.time).localeCompare(b.date + (b.time || "")));
    if (!l.length) return alert("No timed appointments this week yet — stops need a time to go on the calendar.");
    download(`fieldplanner-week-${week}.ics`, icsCalendar(l.map((s) => icsEvent(s, stopAddr(db, s)))), "text/calendar");
  };
  const emailSchedule = () => {
    let body = "Schedule for the week of " + shortDay(week) + "\n";
    for (let i = 0; i < 5; i++) {
      const d = addDays(week, i);
      const t = dayTitle(db, d);
      const l = dayBizs(db, d);
      body += "\n" + niceDay(d) + (t ? " — " + t : "") + "\n";
      if (!l.length) {
        body += "  —\n";
        continue;
      }
      for (const s of l) body += "  " + (s.time ? fmtTime(s.time) + "  " : "") + s.business + (stopAddr(db, s) ? "  (" + stopAddr(db, s) + ")" : "") + "\n";
    }
    location.href = "mailto:?subject=" + encodeURIComponent("Weekly schedule — week of " + shortDay(week)) + "&body=" + encodeURIComponent(body);
  };
  return (
    <>
      <WeekBar week={week} setWeek={setWeek} />
      <div className="row no-print" style={{ marginBottom: 8 }}>
        <button className="ghost grow" onClick={weekIcs}>📅 Week → Outlook (.ics)</button>
        <button className="ghost grow" onClick={emailSchedule}>✉ Email schedule</button>
      </div>
      <button className="primary no-print" onClick={() => window.print()} style={{ marginBottom: 12 }}>🖨️ Print / Save as PDF</button>
      <div className="card">
        <h2 style={{ marginBottom: 2 }}>Weekly Overview</h2>
        <div className="muted small" style={{ marginBottom: 8 }}>Week of {parseDate(week).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</div>
        {[0, 1, 2, 3, 4].map((i) => {
          const d = addDays(week, i);
          const all = stopsOn(db, d).filter((s) => !isEvent(s) && !["Lunch", "Admin", "Drive Time"].includes(s.activity || ""));
          const timed = all.filter((s) => s.time);
          const untimed = all.filter((s) => !s.time);
          return (
            <div key={d} style={{ marginBottom: 12 }}>
              <h3 style={{ color: "var(--navy)" }}>{niceDay(d)}{dayTitle(db, d) ? " — " + dayTitle(db, d) : ""}</h3>
              {timed.length > 0 && (
                <table style={{ marginBottom: 6 }}>
                  <thead><tr><th style={{ width: 90 }}>Time</th><th>Business</th><th>Address</th></tr></thead>
                  <tbody>{timed.map((s) => <tr key={s.id}><td>{fmtTime(s.time)}</td><td>{s.business}</td><td>{stopAddr(db, s)}</td></tr>)}</tbody>
                </table>
              )}
              {untimed.length > 0 && <div className="small" style={{ margin: "2px 0 4px" }}><b>Planned stops:</b> {untimed.map((s) => s.business).join(" · ")}</div>}
              {!all.length && <div className="muted small">—</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

type Account = { email: string; keys: { id: string; name: string; can_write: boolean; created_at: string; last_used_at: string | null; revoked_at: string | null }[] };

async function account(op: string, payload: Record<string, unknown> = {}) {
  const res = await fetch("/api/account", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ op, ...payload }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Couldn't save (${res.status}). Check your connection.`);
  return json;
}

export function SettingsView() {
  const st = useStore();
  const cfg = settings(st.db);
  const [acct, setAcct] = useState<Account | null>(null);
  const [msg, setMsg] = useState("");
  const [newKey, setNewKey] = useState("");
  useEffect(() => {
    account("get").then(setAcct).catch(() => setAcct(null));
  }, []);
  const statusText = {
    loading: "Loading…",
    saved: "All changes saved",
    waiting: `${st.pending} change${st.pending === 1 ? "" : "s"} waiting to send`,
    syncing: "Syncing…",
    offline: `No connection. ${st.pending} change${st.pending === 1 ? "" : "s"} saved on this device`,
    signed_out: "Signed out. Your changes are safe on this device",
    error: "Having trouble reaching the server",
  }[st.status];
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg("");
    try {
      await fn();
      setMsg(ok);
      setAcct(await account("get"));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <h3>Sync</h3>
      <div className="card">
        <div className="small" style={{ marginBottom: 8 }}>
          Status: <b>{statusText}</b>
          {st.pendingFiles > 0 && <> · {st.pendingFiles} file(s) waiting</>}
          {st.lastSyncAt ? <span className="muted"> · last sync {new Date(st.lastSyncAt).toLocaleString()}</span> : null}
        </div>
        {st.error && <div className="banner">{st.error}</div>}
        <button className="primary" onClick={() => void syncNow()}>Sync now</button>
        <p className="small muted" style={{ marginTop: 8 }}>Every change syncs on its own within a second or two. Use this if you want to check right now.</p>
      </div>

      <h3>Route ordering</h3>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save<Settings>("settings", { ...cfg, id: "main", startAddress: String(f.get("start") || "").trim(), endAddress: String(f.get("end") || "").trim() });
          setMsg("Saved.");
        }}
      >
        <label>Start address (home or office)</label>
        <input name="start" defaultValue={cfg.startAddress || ""} placeholder="Leave empty to start at the first stop" />
        <label>End address (if not back to the start)</label>
        <input name="end" defaultValue={cfg.endAddress || ""} />
        <button className="primary" type="submit">Save</button>
      </form>

      <h3>Sign-in</h3>
      <div className="card">
        {acct ? (
          <>
            <form onSubmit={(e) => { e.preventDefault(); const email = String(new FormData(e.currentTarget).get("email") || ""); void run(() => account("email", { email }), "Email saved."); }}>
              <label>Email for forgot-PIN links</label>
              <input name="email" type="email" defaultValue={acct.email} />
              <button className="ghost" style={{ width: "100%", marginTop: 6 }} type="submit">Save email</button>
            </form>
            <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => account("pin", { current: f.get("current"), pin: f.get("pin"), pin2: f.get("pin2") }), "PIN changed. Other devices will need the new PIN."); e.currentTarget.reset(); }}>
              <label>Change PIN</label>
              <input name="current" type="password" inputMode="numeric" placeholder="Current PIN" autoComplete="current-password" />
              <input name="pin" type="password" inputMode="numeric" placeholder="New PIN" autoComplete="new-password" style={{ marginTop: 6 }} />
              <input name="pin2" type="password" inputMode="numeric" placeholder="New PIN again" autoComplete="new-password" style={{ marginTop: 6 }} />
              <button className="ghost" style={{ width: "100%", marginTop: 6 }} type="submit">Change PIN</button>
            </form>
          </>
        ) : (
          <div className="muted small">Connect to change your email or PIN.</div>
        )}
        <form action="/api/signout" method="post">
          <button className="danger" style={{ width: "100%", marginTop: 12 }} type="submit" onClick={(e) => { if (st.pending && !confirm(`${st.pending} change(s) haven't sent yet. They stay on this device and send after you sign back in. Sign out?`)) e.preventDefault(); }}>
            Sign out on this device
          </button>
        </form>
      </div>

      <h3>Copilot access</h3>
      <div className="card">
        <p className="small muted">A key lets your Copilot agent look things up, add things and reorder stops. It can never delete anything. Turn a key off any time.</p>
        {acct?.keys.filter((k) => !k.revoked_at).map((k) => (
          <div key={k.id} className="mini">
            <span className="grow">{k.name}{k.can_write ? "" : " (look up only)"}<br /><span className="muted small">{k.last_used_at ? "Last used " + new Date(k.last_used_at).toLocaleString() : "Not used yet"}</span></span>
            <button className="danger" onClick={() => confirm(`Turn off "${k.name}"?`) && void run(() => account("revokeKey", { id: k.id }), "Key turned off.")}>Turn off</button>
          </div>
        ))}
        {newKey && (
          <div className="notice">
            <b>Copy this key now.</b> It won&apos;t be shown again.
            <input readOnly value={newKey} onFocus={(e) => e.currentTarget.select()} style={{ marginTop: 6, fontFamily: "monospace" }} />
          </div>
        )}
        <button className="ghost" style={{ width: "100%", marginTop: 8 }} disabled={!acct} onClick={() => void run(async () => setNewKey((await account("createKey", { name: "Copilot", canWrite: true })).key), "Key made.")}>
          ＋ Make a Copilot key
        </button>
      </div>

      <h3>Backup</h3>
      <div className="card">
        <div className="row">
          <button className="ghost grow" onClick={() => download(`fieldplanner-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ version: 2, exportedAt: Date.now(), ...getDb() }, null, 1), "application/json")}>⬇️ Export backup file</button>
          <label className="ghost grow" style={{ textAlign: "center", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 12px", margin: 0, textTransform: "none", fontSize: ".85rem", color: "var(--navy)", cursor: "pointer" }}>
            ⬆️ Import backup
            <input type="file" accept=".json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importBackup(f).then(setMsg); }} />
          </label>
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>Import works with backups from the old app too. Records are merged, newest edit winning, so nothing newer is overwritten.</p>
      </div>

      {msg && <div className="notice">{msg}</div>}

      <h3>This device</h3>
      <div className="card">
        <button
          className="danger"
          onClick={() => {
            if (st.pending) return alert(`${st.pending} change(s) haven't sent yet. Sync first so nothing is lost.`);
            if (confirm("Clear the Field Planner from THIS device? Everything stays on the server and your other devices.")) void forgetThisDevice().then(() => syncNow());
          }}
        >
          Clear this device and reload from the server
        </button>
      </div>
    </>
  );
}

/** Merges a backup file (new or old app format) into the planner, newest edit winning. Old mileage entries are skipped. */
async function importBackup(file: File): Promise<string> {
  try {
    const data = JSON.parse(await file.text()) as Record<string, unknown>;
    if (!Array.isArray(data.customers)) throw new Error("bad");
    if (!confirm("Merge this backup into your planner? Newer edits are kept.")) return "";
    const db = getDb();
    let n = 0;
    for (const coll of COLLECTIONS) {
      const incoming = (Array.isArray(data[coll]) ? data[coll] : []) as BaseRecord[];
      const current = db[coll] as BaseRecord[];
      const merged = mergeLists(current, incoming);
      const changed = merged.filter((r) => !current.some((c) => c.id === r.id && c.updatedAt === r.updatedAt));
      if (changed.length) {
        importRecords(coll, changed);
        n += changed.length;
      }
    }
    return `Merged ${n} record(s) from the backup.`;
  } catch {
    return "Couldn't read that backup file.";
  }
}
