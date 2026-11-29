// Pure helpers shared by import-legacy.mjs and verify-legacy.mjs (and tested in tests/).

/** The collections moved from the old app. Mileage is left out on purpose: its one entry was a test (Jay, 2026-11-29). */
export const LEGACY_COLLECTIONS = ["customers", "stops", "actions", "days"];
export const SKIPPED_COLLECTIONS = ["mileage"];

/** JSON with keys sorted, so two copies of a record compare equal however their keys were ordered. */
export function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

/** Must match legacyFileId() in src/lib/shared/timeline.ts. */
export const legacyFileId = (customerId) => "bill-" + customerId;

const extOf = (p) => (/\.([a-z0-9]+)$/i.exec(p || "")?.[1] || "").toLowerCase();

/** Every file a customer points at: the files list plus the old single bill photo. */
export function fileRefsOf(customer) {
  const refs = [];
  for (const f of customer.files || []) {
    if (f && f.path) refs.push({ id: f.id, customerId: customer.id, name: f.name || f.path.split("/").pop(), ext: f.ext || extOf(f.path), path: f.path });
  }
  if (customer.billFile && !refs.some((r) => r.path === customer.billFile)) {
    refs.push({ id: legacyFileId(customer.id), customerId: customer.id, name: "File." + extOf(customer.billFile), ext: extOf(customer.billFile), path: customer.billFile });
  }
  return refs;
}

/**
 * Compares the old file's records with what's in the database.
 * Returns problems (missing or different records) and records that were
 * edited later in the new app (fine, and reported separately).
 */
export function compareCollection(name, original, stored) {
  const byId = new Map(stored.map((r) => [r.id, r]));
  const problems = [];
  const newer = [];
  const seen = new Set();
  for (const rec of original) {
    if (seen.has(rec.id)) {
      problems.push(`${name}: id ${rec.id} appears twice in the old file`);
      continue;
    }
    seen.add(rec.id);
    const db = byId.get(rec.id);
    if (!db) {
      problems.push(`${name}: ${rec.id} is missing from the database`);
      continue;
    }
    if (canonical(db.data) === canonical(rec)) continue;
    if (Number(db.updated_at) > Number(rec.updatedAt || 0)) newer.push(`${name}: ${rec.id}`);
    else problems.push(`${name}: ${rec.id} is different in the database`);
  }
  return { problems, newer, extra: stored.filter((r) => !seen.has(r.id)).length };
}

/**
 * Files sitting in the old repo's data/files/<customer id>/ folders that no
 * customer points at any more (an upload whose link was lost in a sync
 * clash). They're moved over too and linked back to their customer.
 */
export function orphanFiles(customers, diskPaths) {
  const referenced = new Set(customers.flatMap((c) => fileRefsOf(c).map((r) => r.path)));
  const byId = new Map(customers.map((c) => [c.id, c]));
  const out = [];
  for (const p of diskPaths) {
    const m = /^data\/files\/([^/]+)\/([^/]+)\.([a-z0-9]+)$/i.exec(p);
    if (!m || referenced.has(p)) continue;
    const customer = byId.get(m[1]);
    if (!customer) continue;
    out.push({ id: m[2], customerId: m[1], name: "Recovered file." + m[3].toLowerCase(), ext: m[3].toLowerCase(), path: p });
  }
  return out;
}
