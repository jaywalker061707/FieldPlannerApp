"use client";

import { useMemo, useState } from "react";
import { locationOptions, mapUrl, zipOf } from "@/lib/shared/address";
import { shortDay } from "@/lib/shared/dates";
import { customerFiles, noteCounts } from "@/lib/shared/timeline";
import { CustomerDetail, NOTES_FILTER } from "../customer-detail";
import { CustomerFiles } from "../files";
import { AddToDay, ImportCustomers } from "../forms";
import { custById, customers } from "../model";
import { useStore } from "../store";
import { copyText, ModalTitle, openMailto, useModal } from "../ui";

export type CustomerFilter = { search: string; zips: string[]; sort: "name" | "visit" | "town" };

export function CustomersView({ filter, setFilter, openDay }: { filter: CustomerFilter; setFilter: (f: CustomerFilter) => void; openDay: (d: string) => void }) {
  const { db } = useStore();
  const modal = useModal();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const all = customers(db);
  const notes = useMemo(() => noteCounts(customers(db), db), [db]);
  const locs = useMemo(() => locationOptions(all.map((c) => c.address)), [all]);
  const labelFor = (zip: string) => locs.find((l) => l.zip === zip)?.label || zip;
  const q = filter.search.toLowerCase();
  const list = all.filter((c) => !q || [c.name, c.address, c.contact, c.account].join(" ").toLowerCase().includes(q)).filter((c) => !filter.zips.length || filter.zips.includes(zipOf(c.address)));
  if (filter.sort === "visit") list.sort((a, b) => String(a.lastVisit || "").localeCompare(String(b.lastVisit || "")) || a.name.localeCompare(b.name));
  else if (filter.sort === "town") list.sort((a, b) => labelFor(zipOf(a.address)).localeCompare(labelFor(zipOf(b.address))) || a.name.localeCompare(b.name));
  else list.sort((a, b) => a.name.localeCompare(b.name));
  const summary = !filter.zips.length ? "All locations" : filter.zips.length === 1 ? labelFor(filter.zips[0]) : `${filter.zips.length} locations selected`;
  const emails = () => [...selected].map((id) => custById(db, id)?.email).filter(Boolean) as string[];
  const toggle = (id: string, on: boolean) => {
    const n = new Set(selected);
    if (on) n.add(id);
    else n.delete(id);
    setSelected(n);
  };

  return (
    <>
      <div className="row searchbar">
        <input className="grow" placeholder="Search customers…" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
        <button className="ghost" style={{ flex: "none" }} onClick={() => modal.open(<ImportCustomers />)}>⬆ Import</button>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <button
          className="ghost grow"
          onClick={() => (locs.length ? modal.open(<LocationFilter filter={filter} setFilter={setFilter} />) : alert("No addresses with a recognizable ZIP code yet."))}
        >
          📍 {summary} ▾
        </button>
        <select className="grow" value={filter.sort} onChange={(e) => setFilter({ ...filter, sort: e.target.value as CustomerFilter["sort"] })}>
          <option value="name">Sort: Name</option>
          <option value="visit">Sort: Longest since visit</option>
          <option value="town">Sort: Location</option>
        </select>
      </div>
      {selected.size > 0 && (
        <div className="card" style={{ position: "sticky", top: 54, zIndex: 10, borderColor: "var(--teal)" }}>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <b className="grow">{selected.size} selected</b>
            <button className="ghost" onClick={() => modal.open(<AddToDay ids={[...selected]} onDone={(d) => { setSelected(new Set()); openDay(d); }} />)}>＋ Add to a day</button>
            <button className="ghost" onClick={() => openMailto(emails())}>✉ Email</button>
            <button className="ghost" onClick={() => (emails().length ? copyText(emails().join("; "), `${emails().length} address(es) copied — paste into the BCC field.`) : alert("No email addresses in the selection."))}>Copy emails</button>
            <button className="ghost" onClick={() => setSelected(new Set())} aria-label="Clear selection">✕</button>
          </div>
        </div>
      )}
      {list.length ? (
        list.map((c) => (
          <div key={c.id} className="card" style={{ padding: "10px 12px" }}>
            <div className="row">
              <input type="checkbox" style={{ width: 22, height: 22, flex: "none", accentColor: "var(--teal)" }} checked={selected.has(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} aria-label={`Select ${c.name}`} />
              <div className="grow" onClick={() => modal.open(<CustomerDetail id={c.id} />)} style={{ cursor: "pointer" }}>
                <div className="biz" style={{ fontWeight: 700 }}>{c.name}</div>
                <div className="muted small">
                  {zipOf(c.address) ? labelFor(zipOf(c.address)) + " · " : ""}
                  {c.address || ""}
                </div>
                <div className="muted small">
                  {c.lastVisit ? "Last visit " + shortDay(c.lastVisit) : "Never visited"}
                  {c.account ? " · #" + c.account : ""}
                </div>
              </div>
              <div className="links" style={{ whiteSpace: "nowrap" }}>
                <a
                  href="#"
                  onClick={(e) => { e.preventDefault(); modal.open(<CustomerDetail id={c.id} initialFilter={NOTES_FILTER} />); }}
                  aria-label={`Notes (${notes.get(c.id) || 0})`}
                  title={notes.get(c.id) ? `${notes.get(c.id)} note(s)` : "No notes yet. Tap to add one."}
                  style={notes.get(c.id) ? { position: "relative" } : { position: "relative", filter: "grayscale(1)", opacity: 0.45 }}
                >
                  📝
                  {!!notes.get(c.id) && <span className="notecount">{notes.get(c.id)}</span>}
                </a>
                {(customerFiles(c).length > 0 || c.billLink) && (
                  <a href="#" onClick={(e) => { e.preventDefault(); modal.open(<CustomerFiles customerId={c.id} />); }} aria-label="Files">📎</a>
                )}
                {c.phone && <a href={`tel:${c.phone}`} aria-label="Call">📞</a>}
                <a href={mapUrl(c.address || c.name)} target="_blank" rel="noopener" aria-label="Map">🧭</a>
              </div>
            </div>
          </div>
        ))
      ) : (
        <div className="empty">
          {q || filter.zips.length ? "No customers match that search/filter." : <>No customers yet.<br />Tap ＋ to add one, or ⬆ Import a list.</>}
        </div>
      )}
    </>
  );
}

function LocationFilter({ filter, setFilter }: { filter: CustomerFilter; setFilter: (f: CustomerFilter) => void }) {
  const { db } = useStore();
  const modal = useModal();
  const [zips, setZips] = useState(filter.zips);
  const locs = locationOptions(customers(db).map((c) => c.address));
  const apply = (z: string[]) => {
    setZips(z);
    setFilter({ ...filter, zips: z });
  };
  return (
    <>
      <ModalTitle>Filter by location</ModalTitle>
      <div className="row" style={{ marginBottom: 8 }}>
        <button className="ghost grow" onClick={() => apply(locs.map((l) => l.zip))}>Select all</button>
        <button className="ghost grow" onClick={() => apply([])}>Clear all</button>
      </div>
      {locs.map((l) => (
        <label key={l.zip} style={{ display: "flex", alignItems: "center", gap: 10, textTransform: "none", fontSize: "1rem", fontWeight: 400, margin: "8px 0" }}>
          <input type="checkbox" style={{ width: 22, height: 22 }} checked={zips.includes(l.zip)} onChange={() => apply(zips.includes(l.zip) ? zips.filter((z) => z !== l.zip) : [...zips, l.zip])} />
          <span className="grow">{l.label}</span>
          <span className="muted small">{l.count}</span>
        </label>
      ))}
      <button className="primary" style={{ marginTop: 10 }} onClick={modal.close}>Done</button>
    </>
  );
}
