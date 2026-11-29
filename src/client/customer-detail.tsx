"use client";

import { useState } from "react";
import { mapUrl } from "@/lib/shared/address";
import { monthLabel, shortDay, todayStr } from "@/lib/shared/dates";
import { parseRecap } from "@/lib/shared/recap";
import { buildTimeline, customerContacts, customerFiles, groupByMonth, searchTimeline, isNoteItem, type TimelineItem } from "@/lib/shared/timeline";
import type { Action, Contact, Customer, Note } from "@/lib/shared/types";
import { CustomerFiles } from "./files";
import { ActionForm, CustomerForm, StopForm } from "./forms";
import { custById, live, uid } from "./model";
import { getDb, save, saveMany, syncNow, useStore } from "./store";
import { ModalTitle, useModal } from "./ui";

export const FILTERS: { label: string; show: (t: TimelineItem) => boolean }[] = [
  { label: "All", show: () => true },
  { label: "Notes", show: isNoteItem },
  { label: "Visits", show: (t) => t.kind === "visit" },
  { label: "Actions", show: (t) => t.kind === "action" },
  { label: "Files", show: (t) => t.kind === "file" },
];
export const NOTES_FILTER = 1;

export function CustomerDetail({ id, initialFilter = 0 }: { id: string; initialFilter?: number }) {
  const { db } = useStore();
  const modal = useModal();
  const [filter, setFilter] = useState(initialFilter);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const c = custById(db, id);
  if (!c) return null;
  const contacts = customerContacts(c);
  const acts = live(db.actions).filter((a) => a.customerId === id && a.status !== "Done");
  const timeline = buildTimeline(c, db);
  const shown = searchTimeline(timeline.filter(FILTERS[filter].show), q);
  const fileCount = customerFiles(c).length;

  const openItem = (it: TimelineItem) => {
    if (it.collection === "stops") modal.open(<StopForm id={it.recordId} />);
    else if (it.collection === "actions") modal.open(<ActionForm id={it.recordId} />);
    else if (it.collection === "customers") modal.open(<CustomerFiles customerId={c.id} />);
    else setOpen(open === it.key ? null : it.key);
  };

  return (
    <>
      <ModalTitle>{c.name}</ModalTitle>
      <div className="links" style={{ marginBottom: 8 }}>
        {c.phone && <a href={`tel:${c.phone}`}>📞 Call</a>}
        {c.email && <a href={`mailto:${c.email}`}>✉️ Email</a>}
        <a href={mapUrl(c.address || c.name)} target="_blank" rel="noopener">🧭 Map</a>
        <a href="#" onClick={(e) => { e.preventDefault(); modal.open(<CustomerFiles customerId={c.id} />); }}>📎 Files{fileCount ? ` (${fileCount})` : ""}</a>
      </div>

      <div className="card glance">
        <div className="row">
          <b className="grow">At a glance</b>
          <button className="ghost" style={{ flex: "none" }} onClick={() => modal.open(<GlanceForm id={c.id} />)}>Edit</button>
        </div>
        <dl>
          <dt>Contacts</dt>
          <dd>
            {contacts.length
              ? contacts.map((p) => (
                  <div key={p.id}>
                    {p.main ? "★ " : ""}
                    <b>{p.name || "(no name)"}</b>
                    {p.role ? `, ${p.role}` : ""}
                    {p.phone ? <> · <a href={`tel:${p.phone}`}>{p.phone}</a></> : ""}
                    {p.email ? <> · <a href={`mailto:${p.email}`}>{p.email}</a></> : ""}
                  </div>
                ))
              : <span className="muted">— not on file —</span>}
          </dd>
          {c.account && (<><dt>Account #</dt><dd>{c.account}</dd></>)}
          {c.address && (<><dt>Address</dt><dd>{c.address}</dd></>)}
          {c.setup && (<><dt>Current setup</dt><dd>{c.setup}</dd></>)}
          {c.painPoints && (<><dt>Needs and pain points</dt><dd>{c.painPoints}</dd></>)}
          {c.standing && (<><dt>Where things stand</dt><dd>{c.standing}</dd></>)}
          {c.notes && (<><dt>General notes</dt><dd>{c.notes}</dd></>)}
          <dt>Last visit</dt>
          <dd>{c.lastVisit ? shortDay(c.lastVisit) : "Never visited"}</dd>
        </dl>
      </div>

      {acts.length > 0 && (
        <>
          <h3>Open action items</h3>
          {acts.map((a) => (
            <div key={a.id} className="mini" onClick={() => modal.open(<ActionForm id={a.id} />)} style={{ cursor: "pointer" }}>
              <span className="grow">{a.desc}</span>
              {a.due && <span className="t">{shortDay(a.due)}</span>}
              <span className={`pr-${a.priority}`}>{a.priority}</span>
            </div>
          ))}
        </>
      )}

      <div className="row" style={{ marginTop: 14, gap: 8, flexWrap: "wrap" }}>
        <button className="ghost" style={{ flex: "1 1 auto", whiteSpace: "nowrap" }} onClick={() => modal.open(<StopForm date={todayStr()} business={c.name} />)}>＋ Plan visit</button>
        <button className="ghost" style={{ flex: "1 1 auto", whiteSpace: "nowrap" }} onClick={() => modal.open(<ActionForm customerId={c.id} />)}>＋ Action item</button>
        <button className="ghost" style={{ flex: "1 1 auto", whiteSpace: "nowrap" }} onClick={() => modal.open(<NoteForm customerId={c.id} />)}>＋ Note</button>
        <button className="ghost" style={{ flex: "1 1 auto", whiteSpace: "nowrap" }} onClick={() => modal.open(<PasteRecap customerId={c.id} />)}>📋 Paste recap</button>
        <button className="ghost" style={{ flex: "1 1 auto", whiteSpace: "nowrap" }} onClick={() => modal.open(<CustomerForm id={c.id} />)}>Edit details</button>
      </div>

      <h3>History</h3>
      <input placeholder="Search this customer's history…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="filters">
        {FILTERS.map((f, i) => (
          <button key={f.label} className={i === filter ? "on" : ""} onClick={() => setFilter(i)}>{f.label}</button>
        ))}
      </div>
      {shown.length === 0 && <div className="empty">{timeline.length ? "Nothing matches." : "No history yet. Visits, notes, recaps and files show up here."}</div>}
      {groupByMonth(shown).map((g) => (
        <div key={g.month || "undated"}>
          <div className="tl-month">{g.month ? monthLabel(g.month + "-01") : "No date"}</div>
          <div className="card" style={{ padding: "2px 10px" }}>
            {g.items.map((it) => (
              <TimelineRow key={it.key} it={it} expanded={open === it.key} onOpen={() => openItem(it)} />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function TimelineRow({ it, expanded, onOpen }: { it: TimelineItem; expanded: boolean; onOpen: () => void }) {
  const n = it.note;
  const icon = { visit: "🏢", event: "🕑", recap: "🧾", note: "📝", action: "✅", file: "📎" }[it.kind];
  return (
    <div className="tl-item" onClick={onOpen}>
      <div className="tl-head">
        <span>{icon}</span>
        <b style={{ color: "var(--navy)" }}>{it.title}</b>
        <span>{it.date ? shortDay(it.date) : ""}</span>
        {it.status && <span className={`chip st-${it.status.replace(" ", "")}`} style={{ cursor: "default" }}>{it.status}</span>}
        {it.author === "Copilot" && <span className="chip by-copilot" style={{ cursor: "default" }}>by Copilot</span>}
      </div>
      {it.detail && <div className={`tl-text ${expanded ? "" : "clip"}`}>{it.detail}</div>}
      {expanded && n && (
        <div className="small" style={{ marginTop: 6 }} onClick={(e) => e.stopPropagation()}>
          {n.attendees && (<><b>Who was there</b><div style={{ whiteSpace: "pre-wrap" }}>{n.attendees}</div></>)}
          {n.learned && (<><b>What we learned</b><div style={{ whiteSpace: "pre-wrap" }}>{n.learned}</div></>)}
          {n.nextSteps && n.nextSteps.length > 0 && (<><b>Next steps</b><ul style={{ paddingLeft: 18 }}>{n.nextSteps.map((s, i) => <li key={i}>{s}</li>)}</ul></>)}
          {n.body && <div style={{ whiteSpace: "pre-wrap" }}>{n.body}</div>}
          {it.author === "Copilot" && <UndoButton collection="notes" id={n.id} />}
        </div>
      )}
    </div>
  );
}

/** Undo the last change Copilot made to a record (asks the server, which keeps every before/after). */
export function UndoButton({ collection, id }: { collection: string; id: string }) {
  const [msg, setMsg] = useState("");
  return (
    <div style={{ marginTop: 8 }}>
      <button
        className="ghost"
        onClick={async () => {
          if (!confirm("Undo Copilot's last change to this?")) return;
          const res = await fetch("/api/undo", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ collection, id }) }).catch(() => null);
          const json = res ? await res.json().catch(() => ({})) : {};
          setMsg(res?.ok ? "Undone." : json.error || "Needs a connection to undo.");
          void syncNow();
        }}
      >
        ↩ Undo Copilot&apos;s change
      </button>
      {msg && <span className="small muted"> {msg}</span>}
    </div>
  );
}

function NoteForm({ customerId }: { customerId: string }) {
  const modal = useModal();
  return (
    <>
      <ModalTitle>Add a note</ModalTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const text = String(f.get("body") || "").trim();
          if (!text) return;
          save<Note>("notes", { id: uid(), customerId, date: String(f.get("date") || todayStr()), type: "note", author: "Jay", summary: text.split("\n")[0].slice(0, 140), body: text });
          modal.open(<CustomerDetail id={customerId} />);
        }}
      >
        <label>Date</label>
        <input type="date" name="date" defaultValue={todayStr()} />
        <label>Note</label>
        <textarea name="body" autoFocus style={{ minHeight: 120 }} />
        <button className="primary" type="submit">Save note</button>
      </form>
    </>
  );
}

function PasteRecap({ customerId }: { customerId: string }) {
  const modal = useModal();
  const [text, setText] = useState("");
  const [date, setDate] = useState(todayStr());
  const [makeActions, setMakeActions] = useState(true);
  const parsed = parseRecap(text);
  return (
    <>
      <ModalTitle>Paste a Copilot recap</ModalTitle>
      <p className="small muted">Paste the recap Copilot wrote. It gets filed in History, and each next step can become an action item.</p>
      <label>Meeting date</label>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <label>Recap</label>
      <textarea style={{ minHeight: 180 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Summary: Met with Dana, the office manager…\nWho was there: Dana Smith (office manager)\nWhat we learned: Internet drops daily…\nNext steps:\n- Send proposal by Friday"} />
      {text.trim() && (
        <div className="small" style={{ margin: "8px 0" }}>
          <b>Summary:</b> {parsed.summary || <span className="muted">(none found)</span>}
          <br />
          <b>Next steps found:</b> {parsed.nextSteps.length}
        </div>
      )}
      <label style={{ display: "flex", alignItems: "center", gap: 8, textTransform: "none" }}>
        <input type="checkbox" style={{ width: "auto" }} checked={makeActions} onChange={(e) => setMakeActions(e.target.checked)} /> Turn next steps into action items
      </label>
      <button
        className="primary"
        disabled={!text.trim()}
        onClick={() => {
          const noteId = uid();
          save<Note>("notes", { id: noteId, customerId, date, type: "recap", author: "Copilot", summary: parsed.summary || text.trim().slice(0, 140), attendees: parsed.attendees, learned: parsed.learned, nextSteps: parsed.nextSteps, body: parsed.summary ? "" : text.trim() });
          const c = custById(getDb(), customerId);
          if (makeActions && parsed.nextSteps.length) {
            saveMany(
              "actions",
              parsed.nextSteps.map((desc) => ({ id: uid(), business: c?.name || "", desc, priority: "Medium", status: "Open", due: "", notes: "From meeting recap " + date, customerId, completed: "", noteId }) as Action),
            );
          }
          modal.open(<CustomerDetail id={customerId} />);
        }}
      >
        File it
      </button>
    </>
  );
}

function GlanceForm({ id }: { id: string }) {
  const { db } = useStore();
  const modal = useModal();
  const c = custById(db, id);
  const [contacts, setContacts] = useState<Contact[]>(() => (c ? customerContacts(c).map((p) => ({ ...p, id: p.id === "main" ? uid() : p.id })) : []));
  if (!c) return null;
  const set = (i: number, patch: Partial<Contact>) => setContacts(contacts.map((p, k) => (k === i ? { ...p, ...patch } : patch.main ? { ...p, main: false } : p)));
  return (
    <>
      <ModalTitle>{c.name} — at a glance</ModalTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const list = contacts.filter((p) => p.name || p.phone || p.email);
          if (list.length && !list.some((p) => p.main)) list[0].main = true;
          const main = list.find((p) => p.main);
          // The main contact is also kept in the original fields, so older screens and exports still show it.
          save<Customer>("customers", {
            ...c,
            contacts: list,
            contact: main?.name ?? c.contact,
            phone: main?.phone ?? c.phone,
            email: main?.email ?? c.email,
            setup: String(f.get("setup") || "").trim(),
            painPoints: String(f.get("painPoints") || "").trim(),
            standing: String(f.get("standing") || "").trim(),
            notes: String(f.get("notes") || "").trim(),
          });
          modal.open(<CustomerDetail id={c.id} />);
        }}
      >
        <label>Contacts</label>
        {contacts.map((p, i) => (
          <div key={p.id} className="card" style={{ padding: 8 }}>
            <input placeholder="Name" value={p.name} onChange={(e) => set(i, { name: e.target.value })} />
            <input placeholder="Role (e.g. office manager)" value={p.role || ""} onChange={(e) => set(i, { role: e.target.value })} style={{ marginTop: 6 }} />
            <input placeholder="Phone" type="tel" value={p.phone || ""} onChange={(e) => set(i, { phone: e.target.value })} style={{ marginTop: 6 }} />
            <input placeholder="Email" type="email" value={p.email || ""} onChange={(e) => set(i, { email: e.target.value })} style={{ marginTop: 6 }} />
            <div className="row" style={{ marginTop: 6 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, textTransform: "none", margin: 0 }} className="grow">
                <input type="radio" name="mainContact" style={{ width: "auto" }} checked={!!p.main} onChange={() => set(i, { main: true })} /> Main contact
              </label>
              <button type="button" className="danger" style={{ flex: "none" }} onClick={() => setContacts(contacts.filter((_, k) => k !== i))}>Remove</button>
            </div>
          </div>
        ))}
        <button type="button" className="ghost" style={{ width: "100%" }} onClick={() => setContacts([...contacts, { id: uid(), name: "", main: !contacts.length }])}>＋ Add a contact</button>
        <label>Current setup (internet, phones, contracts…)</label>
        <textarea name="setup" defaultValue={c.setup || ""} />
        <label>Needs and pain points</label>
        <textarea name="painPoints" defaultValue={c.painPoints || ""} />
        <label>Where things stand</label>
        <input name="standing" defaultValue={c.standing || ""} placeholder="e.g. Proposal sent, follow up in January" />
        <label>General notes</label>
        <textarea name="notes" defaultValue={c.notes || ""} />
        <button className="primary" type="submit">Save</button>
      </form>
    </>
  );
}

