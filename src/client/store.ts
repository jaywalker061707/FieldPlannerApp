"use client";

import { useSyncExternalStore } from "react";
import { incomingWins } from "@/lib/shared/merge";
import { blankDb, COLLECTIONS, type BaseRecord, type Collection, type Db } from "@/lib/shared/types";
import { askToKeepStorage, idbDel, idbGet, idbKeys, idbSet } from "./idb";

/**
 * Live sync.
 *
 * 1. Every change is saved on this device first (IndexedDB), and added to
 *    an "outbox" of changes waiting to send.
 * 2. About a second later the outbox is sent to the server, and the reply
 *    brings back everything that changed elsewhere.
 * 3. No signal? The outbox just waits, survives the app being closed, and
 *    goes out by itself once a connection works.
 *
 * Newest edit wins, record by record, the same rule as the old app.
 */

export type SyncStatus = "loading" | "saved" | "waiting" | "syncing" | "offline" | "signed_out" | "error";

type State = {
  db: Db;
  ready: boolean;
  status: SyncStatus;
  pending: number;
  pendingFiles: number;
  lastSyncAt: number;
  error: string;
};

type OutboxEntry = { collection: Collection; record: BaseRecord };
type PendingFile = { id: string; customerId: string; name: string; ext: string; blob: Blob };

const PUSH_DELAY_MS = 800;
const PULL_EVERY_MS = 20_000;
const PUSH_BATCH = 400;

let state: State = {
  db: blankDb(),
  ready: false,
  status: "loading",
  pending: 0,
  pendingFiles: 0,
  lastSyncAt: 0,
  error: "",
};
let cursor = 0;
const outbox = new Map<string, OutboxEntry>();
const listeners = new Set<() => void>();
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let dbSaveTimer: ReturnType<typeof setTimeout> | null = null;
let syncing = false;
let syncAgain = false;
let started = false;

const keyOf = (c: Collection, id: string) => `${c}:${id}`;

function emit(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useStore(): State {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export function getDb(): Db {
  return state.db;
}

/* ---------------- local persistence ---------------- */

function persistDbSoon() {
  if (dbSaveTimer) clearTimeout(dbSaveTimer);
  dbSaveTimer = setTimeout(() => {
    dbSaveTimer = null;
    idbSet("db", state.db).catch(() => {});
  }, 300);
}

function persistOutbox() {
  // Saved straight away: this is what guarantees nothing typed is lost.
  return idbSet("outbox", [...outbox.values()]).catch(() => {});
}

function putLocal(db: Db, collection: Collection, record: BaseRecord): Db {
  const list = (db[collection] as BaseRecord[]) || [];
  const i = list.findIndex((r) => r.id === record.id);
  const next = list.slice();
  if (i >= 0) next[i] = record;
  else next.push(record);
  return { ...db, [collection]: next };
}

/* ---------------- changes from the screens ---------------- */

/** Saves a record (new or edited). Returns the saved copy. */
export function save<T extends BaseRecord>(collection: Collection, record: Omit<T, "updatedAt"> & { updatedAt?: number }): T {
  return saveMany(collection, [record])[0] as T;
}

export function saveMany(collection: Collection, records: (Omit<BaseRecord, "updatedAt"> & { updatedAt?: number })[]): BaseRecord[] {
  let now = Date.now();
  let db = state.db;
  const saved: BaseRecord[] = [];
  for (const r of records) {
    // Strictly increasing timestamps, so two quick edits never tie.
    const prev = db[collection].find((x) => x.id === r.id) as BaseRecord | undefined;
    const ts = Math.max(now, (prev?.updatedAt ?? 0) + 1);
    now = ts + 1;
    const rec = { ...r, updatedAt: ts, by: "jay" } as BaseRecord;
    db = putLocal(db, collection, rec);
    outbox.set(keyOf(collection, rec.id), { collection, record: rec });
    saved.push(rec);
  }
  emit({ db, pending: outbox.size, status: state.status === "signed_out" ? "signed_out" : "waiting" });
  persistOutbox();
  persistDbSoon();
  schedulePush();
  return saved;
}

/**
 * Adds records exactly as they are, keeping their own edit times (used by
 * backup import), so an old copy never beats a newer edit.
 */
export function importRecords(collection: Collection, records: BaseRecord[]) {
  let db = state.db;
  for (const rec of records) {
    db = putLocal(db, collection, rec);
    outbox.set(keyOf(collection, rec.id), { collection, record: rec });
  }
  emit({ db, pending: outbox.size, status: "waiting" });
  persistOutbox();
  persistDbSoon();
  schedulePush();
}

/** Removes a record from view. It's kept (marked deleted) so another device can't bring it back. */
export function remove(collection: Collection, id: string) {
  const rec = state.db[collection].find((r) => r.id === id) as BaseRecord | undefined;
  if (rec) save(collection, { ...rec, deleted: true });
}

/* ---------------- files ---------------- */

export async function queueFile(f: PendingFile) {
  await idbSet("file:" + f.id, f);
  emit({ pendingFiles: state.pendingFiles + 1 });
  schedulePush();
}

export async function localFile(id: string): Promise<Blob | null> {
  const f = await idbGet<PendingFile>("file:" + id);
  return f?.blob ?? null;
}

async function uploadPendingFiles(): Promise<boolean> {
  const keys = await idbKeys("file:");
  emit({ pendingFiles: keys.length });
  for (const key of keys) {
    const f = await idbGet<PendingFile>(key);
    if (!f) continue;
    const form = new FormData();
    form.set("file", f.blob, f.name);
    form.set("id", f.id);
    form.set("customerId", f.customerId);
    form.set("name", f.name);
    form.set("ext", f.ext);
    const res = await fetch("/api/files", { method: "POST", body: form, credentials: "same-origin" });
    if (res.status === 401) throw new SignedOut();
    if (!res.ok) throw new Error(`File upload failed (${res.status})`);
    await idbDel(key);
    emit({ pendingFiles: Math.max(0, state.pendingFiles - 1) });
  }
  return true;
}

/* ---------------- talking to the server ---------------- */

class SignedOut extends Error {}

function schedulePush(delay = PUSH_DELAY_MS) {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void syncNow();
  }, delay);
}

function applyPulled(changes: { collection: Collection; record: BaseRecord }[]) {
  if (!changes.length) return;
  let db = state.db;
  for (const { collection, record } of changes) {
    if (!(COLLECTIONS as readonly string[]).includes(collection)) continue;
    const waiting = outbox.get(keyOf(collection, record.id));
    if (waiting && !incomingWins(record, waiting.record)) continue; // our unsent edit is newer
    const local = db[collection].find((r) => r.id === record.id) as BaseRecord | undefined;
    if (local && !incomingWins(record, local)) continue;
    db = putLocal(db, collection, record);
  }
  emit({ db });
  persistDbSoon();
}

/** Sends what's waiting and pulls what changed. Safe to call any time; the Sync button calls it too. */
export async function syncNow(): Promise<void> {
  if (!started) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    emit({ status: "offline" });
    return;
  }
  syncing = true;
  emit({ status: "syncing" });
  try {
    await uploadPendingFiles();
    let more = true;
    let rounds = 0;
    while (more && rounds < 50) {
      rounds++;
      const batch = [...outbox.values()].slice(0, PUSH_BATCH);
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ push: batch, cursor }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status === 401) throw new SignedOut();
      if (!res.ok) throw new Error(`The server said ${res.status}`);
      const json = (await res.json()) as {
        changes: { collection: Collection; record: BaseRecord }[];
        cursor: number;
        more: boolean;
        rejected: { index: number; reason: string }[];
      };
      // Only clear entries that weren't edited again while this was in flight.
      for (const sent of batch) {
        const k = keyOf(sent.collection, sent.record.id);
        if (outbox.get(k)?.record.updatedAt === sent.record.updatedAt) outbox.delete(k);
      }
      if (json.rejected?.length) console.warn("Server skipped some changes", json.rejected);
      await persistOutbox();
      applyPulled(json.changes);
      cursor = json.cursor;
      await idbSet("cursor", cursor);
      more = json.more || outbox.size > 0;
    }
    emit({ status: outbox.size ? "waiting" : "saved", pending: outbox.size, lastSyncAt: Date.now(), error: "" });
    try {
      localStorage.setItem("fp_lastsync", String(Date.now()));
    } catch {}
  } catch (e) {
    if (e instanceof SignedOut) {
      emit({ status: "signed_out", pending: outbox.size, error: "" });
    } else {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      emit({
        status: offline ? "offline" : "error",
        pending: outbox.size,
        error: offline ? "" : explain(e),
      });
      // Try again by itself, backing off a little.
      schedulePush(15_000);
    }
  } finally {
    syncing = false;
    if (syncAgain) {
      syncAgain = false;
      schedulePush(200);
    }
  }
}

function explain(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/abort|timeout/i.test(msg)) return "The connection is too slow right now. Your changes are saved here and will send when it improves.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg))
    return "Couldn't reach the server. This network may need a sign-in page, or there's no signal. Your changes are saved here.";
  return msg + ". Your changes are saved here and it will keep trying.";
}

/** Last-chance send when the app is hidden or closed (small batches only; the rest goes next time). */
function flushOnHide() {
  if (!outbox.size) return;
  const batch = [...outbox.values()].slice(0, 60);
  const body = JSON.stringify({ push: batch, cursor });
  if (body.length > 60_000) return;
  try {
    void fetch("/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body,
      keepalive: true,
    });
  } catch {}
}

/* ---------------- start up ---------------- */

export async function startStore() {
  if (started) return;
  started = true;
  void askToKeepStorage();
  try {
    const [db, savedCursor, savedOutbox] = await Promise.all([
      idbGet<Db>("db"),
      idbGet<number>("cursor"),
      idbGet<OutboxEntry[]>("outbox"),
    ]);
    let next = { ...blankDb(), ...(db || {}) };
    for (const e of savedOutbox || []) {
      outbox.set(keyOf(e.collection, e.record.id), e);
      next = putLocal(next, e.collection, e.record); // unsent edits always show
    }
    cursor = savedCursor || 0;
    const files = await idbKeys("file:");
    emit({ db: next, ready: true, pending: outbox.size, pendingFiles: files.length, status: "waiting" });
  } catch {
    emit({ ready: true, status: "error", error: "This browser won't let the app save data (private mode?)." });
  }

  window.addEventListener("online", () => void syncNow());
  window.addEventListener("offline", () => emit({ status: "offline" }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOnHide();
    else void syncNow();
  });
  window.addEventListener("pagehide", flushOnHide);
  setInterval(() => {
    if (document.visibilityState === "visible") void syncNow();
  }, PULL_EVERY_MS);
  void syncNow();
}

/** For a fresh start on a shared device: forget everything on this device only. */
export async function forgetThisDevice() {
  outbox.clear();
  cursor = 0;
  await Promise.all([idbDel("db"), idbDel("outbox"), idbDel("cursor")]);
  emit({ db: blankDb(), pending: 0 });
}
