# BeeLine Field Planner

Jay's field sales planner: customers, daily route plans, visit history,
meeting recaps and action items. Rebuilt in November 2026 on the same stack
as the Kitchen Table tool.

- **Next.js 16** (App Router) on **Vercel**, data in **Neon Postgres**.
- **PIN sign-in** that works on any device (no GitHub token). A session lasts
  90 days; changing the PIN signs out every other device.
- **Live sync.** Every change is saved on the device first, then sent within
  about a second. With no signal it waits (even if the app is closed) and goes
  out on its own later. The ⟳ Sync button still forces a sync.
- **Copilot connection** at `/api/mcp` (MCP over HTTP, Bearer key made in
  More → Settings). Copilot can look things up, add, plan and reorder. It can't
  delete anything or change past days, and every change it makes can be undone.

The old single-file app (`index.html`, `sw.js`, `manifest.json` at the repo
root) is left untouched so the GitHub Pages copy keeps working until the
switch-over. The new app ignores those files.

## Layout

| Path | What's there |
|---|---|
| `src/app` | Pages (`/`, `/login`, `/setup`, `/forgot-pin`, `/reset-pin`) and API routes (`/api/sync`, `/api/files`, `/api/route-order`, `/api/account`, `/api/undo`, `/api/mcp`, `/api/health`). |
| `src/client` | The planner screens, offline store (`store.ts`), drag/number reordering (`reorder.tsx`), customer page with History (`customer-detail.tsx`). |
| `src/lib/shared` | Pure logic used on both sides and tested: merge rule, ordering, route legs, History timeline, recap layout. |
| `src/lib/server` | Database access, files, Google route ordering, Copilot tools, undo. |
| `scripts/migrate.mjs` | Creates the tables. Runs on every Vercel build. |
| `scripts/import-legacy.mjs` | Copies everything from the old `FieldPlanner` data repo in, then verifies it. |
| `public/sw.js` | Lets the app open with no signal. |

## Settings (Vercel → Project → Settings → Environment Variables)

See `.env.local.example`. `DATABASE_URL`, `SESSION_SECRET` and `SETUP_CODE`
are required; `RESEND_API_KEY` (forgot-PIN emails) and `GOOGLE_MAPS_API_KEY`
(Suggest route order, Routes API enabled) turn on those features.

## Switching over from the old app

1. **Sync every device** in the old app (phone, iPad, work computer) so the
   `FieldPlanner` repo has the latest data.
2. Deploy this repo to Vercel with a Neon database connected and the settings
   above. The first build creates the tables.
3. Import and check, from a machine with both repos:
   ```
   DATABASE_URL=... npm run import-legacy -- --repo ../FieldPlanner
   ```
   It copies customers, stops, action items, day titles, bills and photos,
   then compares every record and every file byte for byte and prints
   "Everything from the old app is in the new database". Running it twice is
   safe. Mileage is intentionally not copied (it was a test); it stays in the
   old repo and the backup.
4. Open the new address, go to `/setup`, enter `SETUP_CODE` and choose a PIN.
5. Sign in on each device and add it to the home screen. Stop using the old
   app; it stays readable as a fallback.

A full backup taken before the rebuild lives on the `backup/2026-11-29-before-rebuild`
branch of `FieldPlanner`.

## Development

```
npm ci
npm test          # shared logic
npm run lint
npm run typecheck
npm run dev       # needs DATABASE_URL, SESSION_SECRET, SETUP_CODE in .env.local
```
