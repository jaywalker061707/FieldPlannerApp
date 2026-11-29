<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Field Planner rules

- **Never lose data.** Records are saved exactly as received (`records.data`), newest `updatedAt` wins, and deletes are soft (`deleted: true`) so another device can't bring a record back. Don't add hard deletes.
- Shared, pure logic lives in `src/lib/shared/` and is covered by `npm test`. Keep it free of server and browser imports.
- Copilot tools (`src/lib/server/agent.ts`) must never delete, must not change past days, and must tag writes `by: "copilot"` so they show in History and can be undone.
- After changing anything the import touches, re-run `npm run verify-legacy -- --repo <path to FieldPlanner>` against a test database.
