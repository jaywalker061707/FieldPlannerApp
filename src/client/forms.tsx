"use client";

import { useRef, useState, type FormEvent } from "react";
import { addDays, fmtTime, shortDay, timeChoices, todayStr } from "@/lib/shared/dates";
import { icsCalendar, icsEvent } from "@/lib/shared/ics";
import { customerFiles } from "@/lib/shared/timeline";
import {
  ACT_STATUSES,
  ACTIVITIES,
  DAY_STATUSES,
  PRIORITIES,
  type Action,
  type Customer,
  type Day,
  type Stop,
} from "@/lib/shared/types";
import { addFilesToCustomer, FILE_ACCEPT } from "./files";
import { custById, custByName, customers, dayRecord, live, nextOrdOn, stopAddr, stopsOn, uid } from "./model";
import { getDb, remove, save, saveMany, useStore } from "./store";
import { copyText, download, ModalTitle, openMailto, useModal } from "./ui";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function TimeSelect({ name, value }: { name: string; value?: string }) {
  return (
    <select name={name} defaultValue={value || ""}>
      <option value="">— no time —</option>
      {timeChoices().map((t) => (
        <option key={t} value={t}>
          {fmtTime(t)}
        </option>
      ))}
    </select>
  );
}

function CustomerList() {
  const { db } = useStore();
  return (
    <datalist id="custlist">
      {customers(db).map((c) => (
        <option key={c.id} value={c.name} />
      ))}
    </datalist>
  );
}

/* ---------------- day title ---------------- */

export function setDayTitle(date: string, title: string) {
  const r = dayRecord(getDb(), date) || ({ id: uid(), date, title: "" } as Day);
  save<Day>("days", { ...r, title: title.trim() });
}

/* ---------------- visited / status ---------------- */

function bumpLastVisit(s: Stop) {
  const c = custById(getDb(), s.customerId);
  if (c && (!c.lastVisit || c.lastVisit < s.date)) save<Customer>("customers", { ...c, lastVisit: s.date });
}

export function setVisited(s: Stop, checked: boolean) {
  save<Stop>("stops", { ...s, status: checked ? "Done" : "Planned" });
  if (checked) bumpLastVisit(s);
}

export function cycleStop(s: Stop) {
  const status = DAY_STATUSES[(DAY_STATUSES.indexOf((s.status || "Planned") as (typeof DAY_STATUSES)[number]) + 1) % DAY_STATUSES.length];
  save<Stop>("stops", { ...s, status });
  if (status === "Done") bumpLastVisit(s);
}

export function togglePriority(s: Stop) {
  save<Stop>("stops", { ...s, priority: !s.priority });
}

/* ---------------- stop form ---------------- */

function upsertCustomerFromStop(f: FormData, s: Stop): Customer {
  const db = getDb();
  const existing = custByName(db, s.business);
  const poc = { contact: str(f, "pocName"), phone: str(f, "pocPhone"), email: str(f, "pocEmail") };
  const account = str(f, "account");
  if (!existing) {
    return save<Customer>("customers", {
      id: uid(),
      name: s.business || "",
      account,
      address: s.address || "",
      ...poc,
      billLink: "",
      lastVisit: "",
      notes: "",
    });
  }
  const c = { ...existing };
  if (poc.contact) c.contact = poc.contact;
  if (poc.phone) c.phone = poc.phone;
  if (poc.email) c.email = poc.email;
  if (account) c.account = account;
  if (s.address && !c.address) c.address = s.address;
  const changed = (["contact", "phone", "email", "account", "address"] as const).some((k) => c[k] !== existing[k]);
  return changed ? save<Customer>("customers", c) : existing;
}

export function StopForm({ id, date, time, business }: { id?: string; date?: string; time?: string; business?: string }) {
  const { db } = useStore();
  const modal = useModal();
  const existing = id ? db.stops.find((x) => x.id === id) : undefined;
  const s: Partial<Stop> = existing || {
    date: date || todayStr(),
    time: time || "",
    business: business || "",
    address: custByName(db, business)?.address || "",
    activity: "Visit",
    status: "Planned",
    notes: "",
    unplanned: false,
  };
  const c = existing?.customerId ? custById(db, existing.customerId) : custByName(db, s.business);
  const formRef = useRef<HTMLFormElement>(null);
  // Picking a known business fills in its details (only boxes that are still empty).
  const fill = (value: string) => {
    const m = custByName(getDb(), value);
    const form = formRef.current;
    if (!m || !form) return;
    const pairs: [string, string | undefined][] = [
      ["address", m.address],
      ["account", m.account],
      ["pocName", m.contact],
      ["pocPhone", m.phone],
      ["pocEmail", m.email],
    ];
    for (const [name, v] of pairs) {
      const el = form.elements.namedItem(name) as HTMLInputElement | null;
      if (el && !el.value) el.value = v || "";
    }
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const next: Stop = {
      ...(existing || { id: uid(), updatedAt: 0 }),
      date: str(f, "date"),
      time: str(f, "time"),
      business: str(f, "business"),
      address: str(f, "address"),
      activity: str(f, "activity"),
      status: str(f, "status"),
      notes: str(f, "notes"),
      unplanned: !!f.get("unplanned"),
    } as Stop;
    if (!existing || existing.date !== next.date) next.ord = nextOrdOn(getDb(), next.date);
    const cust = upsertCustomerFromStop(f, next);
    next.customerId = cust.id;
    const files = (f.getAll("stopFiles") as File[]).filter((x) => x && x.size);
    if (files.length) void addFilesToCustomer(cust.id, files);
    save<Stop>("stops", next);
    if (next.status === "Done") bumpLastVisit(next);
    modal.close();
  };
  return (
    <>
      <ModalTitle>{id ? "Edit Business Stop" : "Add Business"}</ModalTitle>
      <form onSubmit={submit} ref={formRef}>
        <label>Date</label>
        <input type="date" name="date" defaultValue={s.date} required />
        <label>Time</label>
        <TimeSelect name="time" value={s.time} />
        <label>Business</label>
        <input name="business" list="custlist" defaultValue={s.business} required autoComplete="off" onInput={(e) => fill(e.currentTarget.value)} />
        <CustomerList />
        <label>Address (optional — Maps finds most places by name)</label>
        <input name="address" defaultValue={s.address || ""} />
        <label>Account #</label>
        <input name="account" defaultValue={c?.account || ""} />
        <label>POC name</label>
        <input name="pocName" defaultValue={c?.contact || ""} />
        <label>POC phone</label>
        <input name="pocPhone" type="tel" defaultValue={c?.phone || ""} />
        <label>POC email</label>
        <input name="pocEmail" type="email" defaultValue={c?.email || ""} />
        <label>
          Attach files{" "}
          {c && customerFiles(c).length
            ? `(${customerFiles(c).length} already on file — new ones are added, not replaced)`
            : "(optional — bill photo, PDF, spreadsheet, etc.)"}
        </label>
        <input type="file" name="stopFiles" multiple accept={FILE_ACCEPT} />
        <label>Activity</label>
        <select name="activity" defaultValue={s.activity || "Visit"}>
          {ACTIVITIES.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <label>Status</label>
        <select name="status" defaultValue={s.status || "Planned"}>
          {DAY_STATUSES.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 8, textTransform: "none" }}>
          <input type="checkbox" name="unplanned" style={{ width: "auto" }} defaultChecked={!!s.unplanned} /> Unplanned stop
        </label>
        <label>Notes (confirmations, what happened…)</label>
        <textarea name="notes" defaultValue={s.notes || ""} />
        <button className="primary" type="submit">
          Save
        </button>
        {existing && (
          <>
            <button type="button" className="ghost" style={{ width: "100%", marginTop: 8 }} onClick={() => modal.open(<ActionForm business={existing.business} customerId={existing.customerId || undefined} />)}>
              ＋ Action item for this business
            </button>
            <button type="button" className="ghost" style={{ width: "100%", marginTop: 8 }} onClick={() => modal.open(<SendToDay id={existing.id} />)}>
              📆 Copy / move to another day
            </button>
            <button
              type="button"
              className="ghost"
              style={{ width: "100%", marginTop: 8 }}
              onClick={() =>
                download(
                  `${existing.business}-${existing.date}`.replace(/[^\w-]+/g, "_") + ".ics",
                  icsCalendar([icsEvent(existing, stopAddr(getDb(), existing))]),
                  "text/calendar",
                )
              }
            >
              📅 Add to Outlook calendar (.ics)
            </button>
            <button
              type="button"
              className="danger"
              style={{ width: "100%", marginTop: 8 }}
              onClick={() => {
                if (confirm("Delete this stop?")) {
                  remove("stops", existing.id);
                  modal.close();
                }
              }}
            >
              Delete Stop
            </button>
          </>
        )}
      </form>
    </>
  );
}

export function SendToDay({ id }: { id: string }) {
  const modal = useModal();
  const { db } = useStore();
  const s = db.stops.find((x) => x.id === id);
  const [date, setDate] = useState(s ? addDays(s.date, 1) : todayStr());
  if (!s) return null;
  const send = (move: boolean) => {
    if (!date) return alert("Pick a day first.");
    const ord = nextOrdOn(getDb(), date);
    if (move) save<Stop>("stops", { ...s, date, status: "Planned", ord });
    else save<Stop>("stops", { ...s, id: uid(), date, status: "Planned", ord });
    modal.close();
  };
  return (
    <>
      <ModalTitle>{s.business} → another day</ModalTitle>
      <label>Which day?</label>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <button className="primary" type="button" onClick={() => send(false)}>
        Copy — keep it on {shortDay(s.date)} too
      </button>
      <button className="ghost" style={{ width: "100%", marginTop: 8 }} type="button" onClick={() => send(true)}>
        Move — take it off {shortDay(s.date)}
      </button>
    </>
  );
}

export function QuickNote({ id }: { id: string }) {
  const modal = useModal();
  const { db } = useStore();
  const s = db.stops.find((x) => x.id === id);
  if (!s) return null;
  return (
    <>
      <ModalTitle>{s.business} — note</ModalTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save<Stop>("stops", { ...s, notes: str(new FormData(e.currentTarget), "notes") });
          modal.close();
        }}
      >
        <textarea name="notes" placeholder="POC info, what happened, next steps…" autoFocus defaultValue={s.notes || ""} />
        <button className="primary" type="submit">
          Save Note
        </button>
        <button type="button" className="ghost" style={{ width: "100%", marginTop: 8 }} onClick={() => modal.open(<ActionForm business={s.business} customerId={s.customerId || undefined} />)}>
          ＋ Turn into action item
        </button>
      </form>
    </>
  );
}

/* ---------------- calendar slot quick add / events ---------------- */

export function SlotMenu({ date, time }: { date: string; time: string }) {
  const modal = useModal();
  const [note, setNote] = useState("");
  const quick = (activity: string) => {
    save<Stop>("stops", { id: uid(), kind: "event", date, time, activity, notes: note.trim(), business: "", address: "", status: "Planned", unplanned: false } as Stop);
    modal.close();
  };
  return (
    <>
      <ModalTitle>{fmtTime(time)} — quick add</ModalTitle>
      <div className="chips">
        {ACTIVITIES.filter((a) => a !== "Visit").map((a) => (
          <button key={a} className="ghost" onClick={() => quick(a)}>
            {a}
          </button>
        ))}
      </div>
      <label>Optional note (added to whichever you tap)</label>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. call Maria back" />
      <button className="primary" onClick={() => modal.open(<StopForm date={date} time={time} />)}>
        🏢 Business stop at this time…
      </button>
    </>
  );
}

export function EventForm({ id }: { id: string }) {
  const modal = useModal();
  const { db } = useStore();
  const s = db.stops.find((x) => x.id === id);
  if (!s) return null;
  return (
    <>
      <ModalTitle>Edit event</ModalTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save<Stop>("stops", { ...s, activity: str(f, "activity"), time: str(f, "time"), notes: str(f, "notes") });
          modal.close();
        }}
      >
        <label>Activity</label>
        <select name="activity" defaultValue={s.activity}>
          {ACTIVITIES.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <label>Time</label>
        <TimeSelect name="time" value={s.time} />
        <label>Note</label>
        <input name="notes" defaultValue={s.notes || ""} />
        <button className="primary" type="submit">
          Save
        </button>
        <button
          type="button"
          className="danger"
          style={{ width: "100%", marginTop: 8 }}
          onClick={() => {
            remove("stops", s.id);
            modal.close();
          }}
        >
          Delete
        </button>
      </form>
    </>
  );
}

/* ---------------- action items ---------------- */

export function cycleAction(a: Action) {
  const status = ACT_STATUSES[(ACT_STATUSES.indexOf((a.status || "Open") as (typeof ACT_STATUSES)[number]) + 1) % ACT_STATUSES.length];
  save<Action>("actions", { ...a, status, completed: status === "Done" ? todayStr() : "" });
}

export function ActionForm({ id, customerId, business }: { id?: string; customerId?: string; business?: string }) {
  const modal = useModal();
  const { db } = useStore();
  const existing = id ? db.actions.find((x) => x.id === id) : undefined;
  const c = custById(db, customerId);
  const a: Partial<Action> = existing || { business: c?.name || business || "", desc: "", priority: "Medium", status: "Open", due: "", notes: "" };
  return (
    <>
      <ModalTitle>{id ? "Edit Action Item" : "Add Action Item"}</ModalTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const biz = str(f, "business");
          const match = custByName(getDb(), biz);
          const status = str(f, "status");
          save<Action>("actions", {
            ...(existing || { id: uid() }),
            business: biz,
            desc: str(f, "desc"),
            priority: str(f, "priority"),
            status,
            due: str(f, "due"),
            notes: str(f, "notes"),
            customerId: match?.id ?? existing?.customerId ?? null,
            completed: status === "Done" ? existing?.completed || todayStr() : "",
          } as Action);
          modal.close();
        }}
      >
        <label>Business</label>
        <input name="business" list="custlist" defaultValue={a.business || ""} />
        <CustomerList />
        <label>Action item</label>
        <input name="desc" defaultValue={a.desc} required />
        <label>Priority</label>
        <select name="priority" defaultValue={a.priority}>
          {PRIORITIES.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <label>Status</label>
        <select name="status" defaultValue={a.status}>
          {ACT_STATUSES.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <label>Due date</label>
        <input name="due" type="date" defaultValue={a.due || ""} />
        <label>Notes</label>
        <textarea name="notes" defaultValue={a.notes || ""} />
        <button className="primary" type="submit">
          Save Action Item
        </button>
        {existing && (
          <button
            type="button"
            className="danger"
            style={{ width: "100%", marginTop: 8 }}
            onClick={() => {
              if (confirm("Delete this action item?")) {
                remove("actions", existing.id);
                modal.close();
              }
            }}
          >
            Delete
          </button>
        )}
      </form>
    </>
  );
}

/* ---------------- customers ---------------- */

export function CustomerForm({ id }: { id?: string }) {
  const modal = useModal();
  const { db } = useStore();
  const existing = custById(db, id);
  const c: Partial<Customer> = existing || {};
  const fileCount = existing ? customerFiles(existing).length : 0;
  return (
    <>
      <ModalTitle>{id ? "Edit Customer" : "Add Customer"}</ModalTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const next = { ...(existing || { id: uid() }) } as Customer;
          for (const k of ["name", "account", "address", "contact", "phone", "email", "billLink", "lastVisit", "notes"] as const)
            (next as Record<string, unknown>)[k] = str(f, k);
          const saved = save<Customer>("customers", next);
          const files = (f.getAll("custFiles") as File[]).filter((x) => x && x.size);
          if (files.length) void addFilesToCustomer(saved.id, files);
          modal.close();
        }}
      >
        <label>Business name</label>
        <input name="name" defaultValue={c.name || ""} required />
        <label>Account #</label>
        <input name="account" defaultValue={c.account || ""} />
        <label>Address (optional — Maps finds most places by name)</label>
        <input name="address" defaultValue={c.address || ""} />
        <div className="muted small" style={{ margin: "-6px 0 6px" }}>
          Location for filtering is picked up from the ZIP code here automatically.
        </div>
        <label>Main contact</label>
        <input name="contact" defaultValue={c.contact || ""} />
        <label>Phone</label>
        <input name="phone" type="tel" defaultValue={c.phone || ""} />
        <label>Email</label>
        <input name="email" type="email" defaultValue={c.email || ""} />
        <label>External link (optional)</label>
        <input name="billLink" defaultValue={c.billLink || ""} placeholder="https://…" />
        <label>
          Attach files {fileCount ? `(${fileCount} already on file — new ones are added, not replaced)` : "(optional — photos, PDFs, spreadsheets, etc.)"}
        </label>
        <input type="file" name="custFiles" multiple accept={FILE_ACCEPT} />
        <label>Last visit</label>
        <input name="lastVisit" type="date" defaultValue={c.lastVisit || ""} />
        <label>General notes</label>
        <textarea name="notes" defaultValue={c.notes || ""} />
        <button className="primary" type="submit">
          Save Customer
        </button>
        {existing && (
          <button
            type="button"
            className="danger"
            style={{ width: "100%", marginTop: 8 }}
            onClick={() => {
              if (confirm("Delete this customer?")) {
                remove("customers", existing.id);
                modal.close();
              }
            }}
          >
            Delete Customer
          </button>
        )}
      </form>
    </>
  );
}

export function ImportCustomers() {
  const modal = useModal();
  const [text, setText] = useState("");
  const run = () => {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const db = getDb();
    const seen = new Set(customers(db).map((c) => c.name.trim().toLowerCase()));
    const add: Customer[] = [];
    let skipped = 0;
    for (const line of lines) {
      const [name, account, address, contact, phone, email] = (line.includes("\t") ? line.split("\t") : line.split(";")).map((p) => p.trim());
      if (!name || seen.has(name.toLowerCase())) {
        skipped++;
        continue;
      }
      seen.add(name.toLowerCase());
      add.push({ id: uid(), updatedAt: 0, name, account: account || "", address: address || "", contact: contact || "", phone: phone || "", email: email || "", billLink: "", lastVisit: "", notes: "" });
    }
    if (add.length) saveMany("customers", add);
    modal.close();
    alert(add.length + " added" + (skipped ? ` · ${skipped} skipped (blank or already in your list)` : ""));
  };
  return (
    <>
      <ModalTitle>Import customers</ModalTitle>
      <div className="small muted" style={{ marginBottom: 6 }}>
        One business per line. Just a name works, or add details separated by <b>semicolons</b> (or paste columns straight from a spreadsheet) in this order:
        <br />
        <b>Name; Account #; Address; Contact; Phone; Email</b>
        <br />
        Include a ZIP code in the address and location filtering picks it up automatically.
        <br />
        <br />
        Businesses already in your list (same name) are skipped, so importing twice won&apos;t create duplicates.
      </div>
      <textarea
        style={{ minHeight: 170 }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"Tony's Pizza; 884412; 123 Main St Lewistown PA 17044; Maria; 717-555-0140; maria@tonys.com\nJoe's Autobody\nCorner Deli; ; 500 Market St Lewistown PA 17044"}
      />
      <button className="primary" onClick={run}>
        Import
      </button>
    </>
  );
}

export function AddToDay({ ids, onDone }: { ids: string[]; onDone: (date: string) => void }) {
  const modal = useModal();
  const [date, setDate] = useState(todayStr());
  return (
    <>
      <ModalTitle>
        Add {ids.length} business{ids.length === 1 ? "" : "es"} to a day
      </ModalTitle>
      <label>Which day?</label>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      <button
        className="primary"
        onClick={() => {
          const db = getDb();
          const base = nextOrdOn(db, date);
          const already = new Set(live(db.stops).filter((s) => s.date === date).map((s) => s.customerId));
          const add: Stop[] = [];
          for (const id of ids) {
            const c = custById(db, id);
            if (!c || already.has(id)) continue;
            add.push({ id: uid(), updatedAt: 0, date, time: "", business: c.name, address: c.address || "", activity: "Visit", status: "Planned", notes: "", unplanned: false, customerId: id, ord: base + add.length });
          }
          if (add.length) saveMany("stops", add);
          modal.close();
          onDone(date);
        }}
      >
        Add to plan
      </button>
    </>
  );
}

export function DayEmail({ date }: { date: string }) {
  const { db } = useStore();
  const items = stopsOn(db, date)
    .filter((s) => s.kind !== "event")
    .map((s) => ({ id: s.id, name: s.business || "", email: custById(db, s.customerId)?.email || "" }));
  const [picked, setPicked] = useState(() => new Set(items.filter((x) => x.email).map((x) => x.id)));
  const chosen = items.filter((x) => picked.has(x.id) && x.email).map((x) => x.email);
  return (
    <>
      <ModalTitle>Email this day&apos;s businesses</ModalTitle>
      <div className="small muted" style={{ marginBottom: 6 }}>
        Uncheck anyone you don&apos;t want. More than one address goes in BCC.
      </div>
      {items.map((x) => (
        <label key={x.id} style={{ display: "flex", alignItems: "center", gap: 10, textTransform: "none", fontSize: "1rem", fontWeight: 400, margin: "8px 0" }}>
          <input
            type="checkbox"
            style={{ width: 22, height: 22 }}
            disabled={!x.email}
            checked={picked.has(x.id)}
            onChange={(e) => {
              const n = new Set(picked);
              if (e.target.checked) n.add(x.id);
              else n.delete(x.id);
              setPicked(n);
            }}
          />
          <span>
            {x.name}
            {!x.email && <span className="muted small"> (no email on file)</span>}
          </span>
        </label>
      ))}
      <button className="primary" onClick={() => openMailto(chosen)}>
        Open email
      </button>
      <button className="ghost" style={{ width: "100%", marginTop: 8 }} onClick={() => (chosen.length ? copyText(chosen.join("; "), `${chosen.length} address(es) copied — paste into the BCC field.`) : alert("No email addresses selected."))}>
        Copy emails
      </button>
    </>
  );
}
