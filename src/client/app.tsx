"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BrandMark } from "@/components/brand";
import { mondayOf, todayStr } from "@/lib/shared/dates";
import { ActionForm, CustomerForm, StopForm } from "./forms";
import { startStore, syncNow, useStore, type SyncStatus } from "./store";
import { ModalHost, useModal } from "./ui";
import { ActionsView } from "./views/actions";
import { CustomersView, type CustomerFilter } from "./views/customers";
import { BossView, DashboardView, MoreView, SettingsView } from "./views/more";
import { TodayView } from "./views/today";
import { WeekView } from "./views/week";

type View = "today" | "week" | "customers" | "actions" | "more" | "dashboard" | "boss" | "settings";
const TITLES: Record<View, string> = {
  today: "Today",
  week: "Week",
  customers: "Customers",
  actions: "Action Items",
  more: "More",
  dashboard: "Dashboard",
  boss: "Weekly Overview",
  settings: "Settings",
};
const MORE_VIEWS: View[] = ["more", "dashboard", "boss", "settings"];

export function App() {
  return (
    <ModalHost>
      <Shell />
    </ModalHost>
  );
}

function syncLabel(status: SyncStatus, pending: number) {
  switch (status) {
    case "saved":
      return ["ok", "All saved"];
    case "syncing":
      return ["", "Syncing…"];
    case "waiting":
      return ["dirty", pending ? `${pending} waiting` : "Sync"];
    case "offline":
      return ["dirty", pending ? `${pending} waiting for signal` : "Offline"];
    case "signed_out":
      return ["err", "Sign in"];
    case "error":
      return ["err", pending ? `${pending} waiting` : "Retrying"];
    default:
      return ["", "Loading…"];
  }
}

function Shell() {
  const st = useStore();
  const modal = useModal();
  const router = useRouter();
  const [view, setView] = useState<View>("today");
  const [day, setDay] = useState(todayStr());
  const [week, setWeek] = useState(mondayOf(todayStr()));
  const [custFilter, setCustFilter] = useState<CustomerFilter>({ search: "", zips: [], sort: "name" });

  useEffect(() => {
    void startStore();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  const go = (v: View) => {
    setView(v);
    window.scrollTo(0, 0);
  };
  const openDay = (d: string) => {
    setDay(d);
    go("today");
  };
  const fab = () => {
    if (view === "customers") modal.open(<CustomerForm />);
    else if (view === "actions") modal.open(<ActionForm />);
    else modal.open(<StopForm date={view === "week" ? week : day} />);
  };
  const [dotClass, label] = syncLabel(st.status, st.pending);
  // A device that has never signed in has nothing to show yet: go straight to sign-in.
  const neverSynced = st.ready && !st.lastSyncAt && !st.db.customers.length && !st.pending;
  // "Signed out" may be left over from before signing in (the store outlives
  // the sign-in page), so check once more before sending the device back to
  // sign-in. Without this, a fresh sign-in bounced between the two pages.
  const rechecked = useRef(false);
  useEffect(() => {
    if (st.status !== "signed_out" || !neverSynced) return;
    if (!rechecked.current) {
      rechecked.current = true;
      void syncNow();
      return;
    }
    router.replace("/login");
  }, [st.status, neverSynced, router]);

  return (
    <>
      <header>
        <div className="brand-lockup">
          <BrandMark />
          <div className="brand-text">
            <span className="brand-word">BeeLine</span>
            <h1>Field Planner — {TITLES[view]}</h1>
          </div>
        </div>
        <button
          id="syncBtn"
          onClick={() => (st.status === "signed_out" ? router.push("/login") : void syncNow())}
          title={st.error || "Every change syncs on its own. Tap to sync now."}
        >
          <span id="syncDot" className={dotClass} />
          <span>{label}</span>
        </button>
      </header>
      <main>
        {st.status === "signed_out" && (
          <div className="banner">
            You&apos;re signed out on this device. Everything you&apos;ve entered is safe here and will send once you{" "}
            <a href="/login" style={{ color: "var(--teal)", fontWeight: 700 }}>sign in again</a>.
          </div>
        )}
        {!st.ready ? (
          <div className="empty">Loading…</div>
        ) : view === "today" ? (
          <TodayView day={day} go={setDay} />
        ) : view === "week" ? (
          <WeekView week={week} setWeek={setWeek} openDay={openDay} openView={(v) => go(v)} />
        ) : view === "customers" ? (
          <CustomersView filter={custFilter} setFilter={setCustFilter} openDay={openDay} />
        ) : view === "actions" ? (
          <ActionsView />
        ) : view === "dashboard" ? (
          <DashboardView week={week} setWeek={setWeek} />
        ) : view === "boss" ? (
          <BossView week={week} setWeek={setWeek} />
        ) : view === "settings" ? (
          <SettingsView />
        ) : (
          <MoreView open={(v) => go(v)} />
        )}
      </main>
      {!MORE_VIEWS.includes(view) && (
        <button className="fab no-print" onClick={fab} aria-label="Add">
          ＋
        </button>
      )}
      <nav className="no-print">
        {(
          [
            ["today", "📅", "Today"],
            ["week", "🗓️", "Week"],
            ["customers", "👥", "Customers"],
            ["actions", "✅", "Actions"],
            ["more", "☰", "More"],
          ] as const
        ).map(([v, ico, text]) => (
          <button key={v} className={view === v || (v === "more" && MORE_VIEWS.includes(view)) ? "active" : ""} onClick={() => go(v)}>
            <span className="ico">{ico}</span>
            {text}
          </button>
        ))}
      </nav>
    </>
  );
}
