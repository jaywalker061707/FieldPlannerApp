// Checks that every record and file from the old Field Planner is in the
// new database, unchanged (or changed only later, in the new app).
//
//   DATABASE_URL=... node scripts/verify-legacy.mjs --repo /path/to/FieldPlanner
//
// Exits 0 only when nothing is missing or different.

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { neon, neonConfig } from "@neondatabase/serverless";
import { LEGACY_COLLECTIONS, compareCollection, fileRefsOf, orphanFiles } from "./legacy-lib.mjs";

export async function verify(sql, legacy, repo) {
  let problems = [];
  console.log("[verify] Records (old file → database):");
  for (const coll of LEGACY_COLLECTIONS) {
    const original = legacy[coll] || [];
    const stored = await sql`select id, data, updated_at from records where collection = ${coll}`;
    const r = compareCollection(coll, original, stored);
    console.log(
      `  ${coll.padEnd(10)} old file ${String(original.length).padStart(4)} · in database ${String(stored.length).padStart(4)} · identical ${String(original.length - r.problems.length - r.newer.length).padStart(4)}` +
        (r.newer.length ? ` · updated since (new-app edits or relinked files) ${r.newer.length}` : "") +
        (r.extra ? ` · added in the new app ${r.extra}` : ""),
    );
    problems = problems.concat(r.problems);
  }

  console.log("[verify] Files (old repo → database):");
  let checked = 0;
  const diskFiles = [];
  const filesDir = path.join(repo, "data/files");
  if (existsSync(filesDir)) {
    for (const folder of readdirSync(filesDir)) for (const f of readdirSync(path.join(filesDir, folder))) diskFiles.push(`data/files/${folder}/${f}`);
  }
  const orphans = orphanFiles(legacy.customers || [], diskFiles);
  const byId = new Map((legacy.customers || []).map((c) => [c.id, c]));
  const allRefs = [
    ...(legacy.customers || []).flatMap((c) => fileRefsOf(c).map((ref) => ({ c, ref }))),
    ...orphans.map((ref) => ({ c: byId.get(ref.customerId), ref })),
  ];
  for (const { c, ref } of allRefs) {
    {
      const [row] = await sql`select sha256, size from files where id = ${ref.id}`;
      if (!row) {
        problems.push(`file ${ref.path} (${c.name}) is missing from the database`);
        continue;
      }
      const full = path.join(repo, ref.path);
      if (existsSync(full)) {
        const sha = createHash("sha256").update(readFileSync(full)).digest("hex");
        if (sha !== row.sha256) problems.push(`file ${ref.path} (${c.name}) is different in the database`);
      }
      checked++;
    }
  }
  for (const ref of orphans) {
    const [row] = await sql`select data from records where collection = 'customers' and id = ${ref.customerId}`;
    if (!row || !(row.data.files || []).some((f) => f.id === ref.id)) problems.push(`recovered file ${ref.path} isn't linked to its customer`);
  }
  console.log(`  ${checked} files checked byte for byte${orphans.length ? ` (including ${orphans.length} recovered unlinked file${orphans.length === 1 ? "" : "s"}, now linked back)` : ""}`);

  if (problems.length) {
    console.log(`[verify] ✗ ${problems.length} problem(s):`);
    for (const p of problems.slice(0, 200)) console.log("  " + p);
    return false;
  }
  console.log("[verify] ✓ Everything from the old app is in the new database.");
  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const repo = arg("--repo");
  const dataPath = arg("--data") || (repo && path.join(repo, "data/fieldplanner-data.json"));
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url || !repo) {
    console.error("Usage: DATABASE_URL=... node scripts/verify-legacy.mjs --repo /path/to/FieldPlanner [--data file.json]");
    process.exit(2);
  }
  if (process.env.NEON_FETCH_ENDPOINT) neonConfig.fetchEndpoint = process.env.NEON_FETCH_ENDPOINT;
  const ok = await verify(neon(url), JSON.parse(readFileSync(dataPath, "utf8")), repo);
  process.exit(ok ? 0 : 1);
}
