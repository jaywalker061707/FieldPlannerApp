// Moves the old Field Planner data (the GitHub file plus bill photos and
// customer files) into the new database, then checks every record.
//
//   DATABASE_URL=... node scripts/import-legacy.mjs --repo /path/to/FieldPlanner
//
// --repo is a checkout of the private FieldPlanner repo (it reads
// data/fieldplanner-data.json and the data/bills and data/files folders).
// Optional: --data some-other.json to import a different copy of the data file.
//
// Safe to run more than once: a record already in the database is only
// replaced if the old file's copy is newer, so edits made in the new app
// are never overwritten. Files that are already there are skipped.

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { neon, neonConfig } from "@neondatabase/serverless";
import { statements } from "./migrate.mjs";
import { LEGACY_COLLECTIONS, SKIPPED_COLLECTIONS, fileRefsOf, orphanFiles } from "./legacy-lib.mjs";
import { verify } from "./verify-legacy.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const repo = arg("--repo");
const dataPath = arg("--data") || (repo && path.join(repo, "data/fieldplanner-data.json"));
const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (!url || !repo || !dataPath) {
  console.error("Usage: DATABASE_URL=... node scripts/import-legacy.mjs --repo /path/to/FieldPlanner [--data file.json]");
  process.exit(2);
}
if (process.env.NEON_FETCH_ENDPOINT) neonConfig.fetchEndpoint = process.env.NEON_FETCH_ENDPOINT;
const sql = neon(url);

const legacy = JSON.parse(readFileSync(dataPath, "utf8"));
console.log(`[import] Read ${dataPath}`);
for (const statement of statements) await sql.query(statement);

// 1. Records, exactly as they are.
for (const coll of LEGACY_COLLECTIONS) {
  const list = legacy[coll] || [];
  for (let i = 0; i < list.length; i += 100) {
    const batch = list.slice(i, i + 100).map(
      (rec) => sql`
        insert into records (collection, id, data, updated_at, deleted, updated_by)
        values (${coll}, ${rec.id}, ${JSON.stringify(rec)}::jsonb, ${Number(rec.updatedAt) || 0}, ${!!rec.deleted}, 'import')
        on conflict (collection, id) do update set
          data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted,
          updated_by = excluded.updated_by, seq = nextval('record_seq'), changed_at = now()
        where records.updated_at < excluded.updated_at
      `,
    );
    await sql.transaction(batch);
  }
  console.log(`[import] ${coll}: ${list.length} records`);
}
for (const coll of SKIPPED_COLLECTIONS) {
  console.log(`[import] ${coll}: ${(legacy[coll] || []).length} record(s) skipped on purpose (kept in the backup only)`);
}

// 2. Files: bill photos and customer files, stored with the same ids the records point at.
let added = 0;
let skipped = 0;
const missing = [];
const diskFiles = [];
const filesDir = path.join(repo, "data/files");
if (existsSync(filesDir)) {
  for (const folder of readdirSync(filesDir)) {
    for (const f of readdirSync(path.join(filesDir, folder))) diskFiles.push(`data/files/${folder}/${f}`);
  }
}
const orphans = orphanFiles(legacy.customers || [], diskFiles);
const toStore = [
  ...(legacy.customers || []).flatMap((c) => fileRefsOf(c).map((ref) => ({ c, ref }))),
  ...orphans.map((ref) => ({ c: (legacy.customers || []).find((x) => x.id === ref.customerId), ref })),
];
for (const { c, ref } of toStore) {
    const [exists] = await sql`select 1 from files where id = ${ref.id}`;
    if (exists) {
      skipped++;
      continue;
    }
    const full = path.join(repo, ref.path);
    if (!existsSync(full)) {
      missing.push(`${c.name}: ${ref.path}`);
      continue;
    }
    const bytes = readFileSync(full);
    const sha = createHash("sha256").update(bytes).digest("hex");
    const mime = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", pdf: "application/pdf" }[ref.ext] || "application/octet-stream";
    await sql`
      insert into files (id, customer_id, name, ext, mime, size, sha256, bytes, legacy_path, deleted)
      values (${ref.id}, ${ref.customerId}, ${ref.name}, ${ref.ext}, ${mime}, ${bytes.length}, ${sha},
              ${"\\x" + bytes.toString("hex")}::bytea, ${ref.path}, false)
      on conflict (id) do nothing
    `;
    added++;
}
console.log(`[import] files: ${added} added, ${skipped} already there${missing.length ? `, ${missing.length} MISSING` : ""}`);

// Link recovered files back to their customer (a new version of the customer, so the original stays in history).
for (const ref of orphans) {
  const [row] = await sql`select data, updated_at from records where collection = 'customers' and id = ${ref.customerId}`;
  if (!row || (row.data.files || []).some((f) => f.id === ref.id)) continue;
  const updatedAt = Math.max(Date.now(), Number(row.updated_at) + 1);
  const next = { ...row.data, files: [...(row.data.files || []), { id: ref.id, name: ref.name, path: ref.path, ext: ref.ext, recovered: true }], updatedAt };
  await sql.transaction([
    sql`insert into record_history (collection, record_id, before, after, actor) values ('customers', ${ref.customerId}, ${JSON.stringify(row.data)}::jsonb, ${JSON.stringify(next)}::jsonb, 'import')`,
    sql`update records set data = ${JSON.stringify(next)}::jsonb, updated_at = ${updatedAt}, updated_by = 'import', seq = nextval('record_seq'), changed_at = now()
        where collection = 'customers' and id = ${ref.customerId}`,
  ]);
  console.log(`[import] recovered an unlinked file for ${row.data.name}: ${ref.path}`);
}
for (const m of missing) console.log("  missing file: " + m);

// 3. Check everything.
const ok = await verify(sql, legacy, repo);
process.exit(ok && !missing.length ? 0 : 1);
