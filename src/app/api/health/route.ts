import { db } from "@/lib/db";

/**
 * Quick "is everything OK?" check: open /api/health in a browser.
 * Returns 200 with database "ok" and record counts, or 503 with what went wrong.
 */
export async function GET() {
  try {
    const rows = await db()`
      select collection, count(*)::int as n from records where not deleted group by collection
    `;
    const counts = Object.fromEntries(rows.map((r) => [r.collection, r.n]));
    const [files] = await db()`select count(*)::int as n from files where not deleted`;
    const [owner] = await db()`select count(*)::int as n from owner`;
    return Response.json(
      { ok: true, database: "ok", signInSetUp: owner.n > 0, counts, files: files.n },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("health check failed", error);
    return Response.json(
      {
        ok: false,
        database: "unreachable",
        hint: "Check the Neon database in Vercel > Storage, and that DATABASE_URL is set.",
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
