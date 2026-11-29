import { test } from "node:test";
import assert from "node:assert/strict";
import { incomingWins, mergeLists } from "../src/lib/shared/merge.ts";
import { moveTo, ordChanges, sortByRoute } from "../src/lib/shared/order.ts";
import { applyOrder, splitIntoLegs } from "../src/lib/shared/route.ts";
import { buildTimeline, customerContacts, customerFiles, groupByMonth, legacyFileId, searchTimeline } from "../src/lib/shared/timeline.ts";
import { parseRecap } from "../src/lib/shared/recap.ts";
import { guessTown, zipOf } from "../src/lib/shared/address.ts";
import type { Customer, Stop } from "../src/lib/shared/types.ts";
import { canonical, compareCollection, fileRefsOf, legacyFileId as scriptLegacyId, orphanFiles } from "../scripts/legacy-lib.mjs";

const stop = (id: string, ord?: number, extra: Partial<Stop> = {}): Stop => ({ id, updatedAt: 1, date: "2026-12-01", business: id, ord, ...extra });

test("newest edit wins, and a tie keeps what's there", () => {
  assert.equal(incomingWins({ updatedAt: 2 }, { updatedAt: 1 }), true);
  assert.equal(incomingWins({ updatedAt: 1 }, { updatedAt: 1 }), false);
  assert.equal(incomingWins({ updatedAt: 1 }, undefined), true);
  const merged = mergeLists([{ id: "a", updatedAt: 5, v: "old" }], [{ id: "a", updatedAt: 6, v: "new" }, { id: "b", updatedAt: 1 }]);
  assert.deepEqual(merged.map((r) => r.id).sort(), ["a", "b"]);
  assert.equal(merged.find((r) => r.id === "a")!.v, "new");
});

test("moving a stop renumbers only what changed", () => {
  const list = sortByRoute([stop("c", 2), stop("a", 0), stop("b", 1), stop("d", 3)]);
  assert.deepEqual(list.map((s) => s.id), ["a", "b", "c", "d"]);
  const moved = moveTo(list, "d", 0);
  assert.deepEqual(moved.map((s) => s.id), ["d", "a", "b", "c"]);
  assert.deepEqual(ordChanges(moved), [
    { id: "d", ord: 0 },
    { id: "a", ord: 1 },
    { id: "b", ord: 2 },
    { id: "c", ord: 3 },
  ]);
  // Typing a position past the end just puts it last.
  assert.deepEqual(moveTo(list, "a", 99).map((s) => s.id), ["b", "c", "d", "a"]);
  assert.deepEqual(ordChanges(list), []);
});

test("stops with no saved order fall back to time, like the old app", () => {
  const list = sortByRoute([stop("late", undefined, { time: "15:00" }), stop("early", undefined, { time: "08:00" })]);
  assert.deepEqual(list.map((s) => s.id), ["early", "late"]);
});

test("long days split into Google Maps legs that join up", () => {
  const stops = Array.from({ length: 23 }, (_, i) => `s${i}`);
  const legs = splitIntoLegs(stops, 10);
  assert.ok(legs.every((l) => l.length <= 10));
  for (let i = 1; i < legs.length; i++) assert.equal(legs[i][0], legs[i - 1][legs[i - 1].length - 1]);
  assert.deepEqual([...new Set(legs.flat())], stops);
  assert.deepEqual(splitIntoLegs(["a", "b"], 10), [["a", "b"]]);
  assert.deepEqual(splitIntoLegs([], 10), []);
});

test("route order from Google is applied, unknown stops keep their place at the end", () => {
  const out = applyOrder([{ id: "a" }, { id: "b" }, { id: "c" }], ["c", "a"]);
  assert.deepEqual(out.map((x) => x.id), ["c", "a", "b"]);
});

test("History shows every stop's note for the customer, any status, plus unlinked stops by name", () => {
  const c: Customer = { id: "c1", updatedAt: 1, name: "Tony's Pizza" };
  const stops: Stop[] = [
    stop("s1", 0, { customerId: "c1", status: "Done", notes: "Met Maria", date: "2026-10-02" }),
    stop("s2", 0, { customerId: "c1", status: "Missed", notes: "Closed", date: "2026-11-05" }),
    stop("s3", 0, { customerId: null, business: "tony's pizza ", notes: "Dropped flyer", date: "2026-09-01" }),
    stop("s4", 0, { customerId: "other", notes: "not theirs" }),
    stop("s5", 0, { customerId: "c1", deleted: true, notes: "deleted" }),
  ];
  const tl = buildTimeline(c, { stops, actions: [], notes: [] });
  assert.deepEqual(tl.map((t) => t.recordId), ["s2", "s1", "s3"]);
  assert.deepEqual(groupByMonth(tl).map((g) => g.month), ["2026-11", "2026-10", "2026-09"]);
  assert.deepEqual(searchTimeline(tl, "maria").map((t) => t.recordId), ["s1"]);
});

test("old single contact fields show as the main contact", () => {
  const c: Customer = { id: "c", updatedAt: 1, name: "X", contact: "Maria", phone: "555" };
  assert.deepEqual(customerContacts(c), [{ id: "main", name: "Maria", phone: "555", email: "", main: true }]);
});

test("the app and the import script agree on the old bill photo's id", () => {
  const c: Customer = { id: "abc", updatedAt: 1, name: "X", billFile: "data/bills/abc.jpg" };
  assert.equal(customerFiles(c)[0].id, legacyFileId("abc"));
  assert.equal(scriptLegacyId("abc"), legacyFileId("abc"));
  assert.deepEqual(fileRefsOf(c).map((r: { id: string }) => r.id), [legacyFileId("abc")]);
});

test("unlinked files in a customer's folder are found for recovery", () => {
  const customers = [{ id: "c1", files: [{ id: "f1", path: "data/files/c1/f1.jpg" }] }];
  const found = orphanFiles(customers, ["data/files/c1/f1.jpg", "data/files/c1/f2.jpg", "data/files/zz/f3.jpg"]);
  assert.deepEqual(found.map((f: { id: string }) => f.id), ["f2"]);
});

test("verification spots missing and changed records, and allows later edits", () => {
  assert.equal(canonical({ b: 1, a: [1, { d: 2, c: 3 }] }), canonical({ a: [1, { c: 3, d: 2 }], b: 1 }));
  const original = [
    { id: "same", updatedAt: 1, x: 1 },
    { id: "changed", updatedAt: 5, x: 1 },
    { id: "edited", updatedAt: 1, x: 1 },
    { id: "gone", updatedAt: 1 },
  ];
  const stored = [
    { id: "same", updated_at: 1, data: { x: 1, updatedAt: 1, id: "same" } },
    { id: "changed", updated_at: 5, data: { id: "changed", updatedAt: 5, x: 2 } },
    { id: "edited", updated_at: 9, data: { id: "edited", updatedAt: 9, x: 2 } },
  ];
  const r = compareCollection("t", original, stored);
  assert.equal(r.problems.length, 2);
  assert.deepEqual(r.newer, ["t: edited"]);
});

test("pasted Copilot recaps are split into their sections", () => {
  const r = parseRecap(`**Summary:** Met Dana about internet drops.
Who was there: Dana Smith (office manager)
What we learned:
- Internet drops daily
- Phones are 12 years old
Next steps:
1. Send proposal by Friday
2. Call back Monday`);
  assert.equal(r.summary, "Met Dana about internet drops.");
  assert.equal(r.attendees, "Dana Smith (office manager)");
  assert.equal(r.learned, "Internet drops daily\nPhones are 12 years old");
  assert.deepEqual(r.nextSteps, ["Send proposal by Friday", "Call back Monday"]);
  assert.equal(parseRecap("just some text").summary, "just some text");
});

test("town and ZIP are read from addresses as before", () => {
  assert.equal(zipOf("123 Main St Lewistown PA 17044"), "17044");
  assert.equal(guessTown("123 Main St, Lewistown, PA 17044"), "Lewistown");
  assert.equal(guessTown("9 Elm St Mc Veytown PA 17051"), "McVeytown");
});

test("note counts include visit notes, notes and recaps, not empty or event stops", async () => {
  const { noteCounts, buildTimeline, isNoteItem } = await import("../src/lib/shared/timeline.ts");
  const c = { id: "c1", name: "Acme", updatedAt: 1 } as Customer;
  const other = { id: "c2", name: "Other", updatedAt: 1 } as Customer;
  const stops = [
    stop("s1", 1, { customerId: "c1", notes: "Talked to Bob" }),
    stop("s2", 2, { customerId: "c1", notes: "  " }),
    stop("s3", 3, { business: "acme", notes: "old unlinked visit" }),
    stop("s4", 4, { kind: "event", notes: "Lunch" }),
    stop("s5", 5, { customerId: "c1", notes: "gone", deleted: true }),
  ];
  const notes = [{ id: "n1", updatedAt: 1, customerId: "c1", date: "2026-12-01", type: "recap", author: "Copilot", summary: "Met" }] as never[];
  const counts = noteCounts([c, other], { stops, notes });
  assert.equal(counts.get("c1"), 3);
  assert.equal(counts.get("c2"), undefined);
  const shown = buildTimeline(c, { stops, actions: [], notes }).filter(isNoteItem);
  assert.equal(shown.length, 3);
});
