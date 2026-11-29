"use client";

import { useState } from "react";
import { shortDay, todayStr } from "@/lib/shared/dates";
import { ActionForm, cycleAction } from "../forms";
import { live } from "../model";
import { useStore } from "../store";
import { useModal } from "../ui";

const PRI: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

export function ActionsView() {
  const { db } = useStore();
  const modal = useModal();
  const [filter, setFilter] = useState<"Open" | "All" | "Done">("Open");
  let list = live(db.actions);
  if (filter === "Open") list = list.filter((a) => a.status !== "Done");
  if (filter === "Done") list = list.filter((a) => a.status === "Done");
  list.sort((a, b) => (PRI[a.priority || "Medium"] ?? 1) - (PRI[b.priority || "Medium"] ?? 1) || String(a.due || "9999").localeCompare(String(b.due || "9999")));
  const today = todayStr();
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        {(["Open", "All", "Done"] as const).map((f) => (
          <button key={f} className="ghost grow" style={filter === f ? { background: "var(--light)", borderColor: "var(--teal)" } : undefined} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
      </div>
      {list.length ? (
        list.map((a) => {
          const overdue = a.due && a.due < today && a.status !== "Done";
          return (
            <div key={a.id} className="card">
              <div className="row">
                <div className="grow">
                  <div style={{ fontWeight: 700 }}>{a.desc}</div>
                  <div className="muted small">
                    {a.business || ""}
                    {a.due && (
                      <>
                        {" "}· Due <span style={overdue ? { color: "var(--red)", fontWeight: 700 } : undefined}>{shortDay(a.due)}</span>
                      </>
                    )}{" "}
                    · <span className={`pr-${a.priority}`}>{a.priority}</span>
                    {a.by === "copilot" && <span className="badge by-copilot"> by Copilot</span>}
                  </div>
                </div>
                <button className={`chip st-${(a.status || "Open").replace(" ", "")}`} onClick={() => cycleAction(a)}>
                  {a.status}
                </button>
              </div>
              {a.notes && <div className="small" style={{ marginTop: 6 }}>{a.notes}</div>}
              <div className="row" style={{ marginTop: 6 }}>
                <div className="grow" />
                <button className="ghost" onClick={() => modal.open(<ActionForm id={a.id} />)}>Edit</button>
              </div>
            </div>
          );
        })
      ) : (
        <div className="empty">No {filter === "All" ? "" : filter.toLowerCase() + " "}action items.</div>
      )}
    </>
  );
}
