// Runs before every build (see "build" in package.json).
//
// Creates or updates the database tables. Every statement is safe to run
// again, so this is a no-op once the database is set up. If it fails, the
// Vercel build fails and the previous version of the site stays live.
//
// With no DATABASE_URL (local build without a database, CI), it skips
// everything.
//
// Moving the old GitHub data in is a separate, deliberate step:
// scripts/import-legacy.mjs (see README).

import { neon, neonConfig } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (!url) {
  console.log("[migrate] No DATABASE_URL set, skipping database setup.");
  process.exit(0);
}

if (process.env.NEON_FETCH_ENDPOINT) {
  neonConfig.fetchEndpoint = process.env.NEON_FETCH_ENDPOINT; // local testing only
}
const sql = neon(url);

export const statements = [
  `create extension if not exists "pgcrypto"`,

  // The one account that owns this planner. A single row (id = 1).
  `create table if not exists owner (
    id integer primary key default 1 check (id = 1),
    name text not null default 'Jay',
    pin_hash text not null,
    email text,
    failed_pin_attempts integer not null default 0,
    locked_until timestamptz,
    session_version integer not null default 1,
    created_at timestamptz not null default now()
  )`,

  // Emailed forgot-PIN links. Only a SHA-256 hash of the token is stored.
  `create table if not exists pin_reset_tokens (
    id uuid primary key default gen_random_uuid(),
    token_hash text not null unique,
    expires_at timestamptz not null,
    used_at timestamptz,
    created_at timestamptz not null default now()
  )`,

  // Every planner record (customers, stops, actions, days, notes) lives
  // here as the same JSON the app works with, so nothing is ever reshaped
  // or dropped on the way in. "seq" goes up on every change, which is how
  // each device asks "what changed since I last looked?".
  `create sequence if not exists record_seq`,
  `create table if not exists records (
    collection text not null,
    id text not null,
    data jsonb not null,
    updated_at bigint not null,
    deleted boolean not null default false,
    seq bigint not null default nextval('record_seq'),
    updated_by text not null default 'jay',
    changed_at timestamptz not null default now(),
    primary key (collection, id)
  )`,
  `alter table records add column if not exists changed_at timestamptz not null default now()`,
  `create index if not exists records_seq_idx on records (seq)`,

  // Before/after of every change, newest last. Powers "Undo" on changes
  // made by the Copilot agent, and is a running audit trail.
  `create table if not exists record_history (
    id bigserial primary key,
    collection text not null,
    record_id text not null,
    before jsonb,
    after jsonb not null,
    actor text not null,
    undone_at timestamptz,
    at timestamptz not null default now()
  )`,
  `create index if not exists record_history_record_idx on record_history (collection, record_id, id)`,
  `create index if not exists record_history_actor_idx on record_history (actor, id)`,

  // Customer files and bill photos. Bytes are stored here so they're
  // private, backed up with everything else, and need no extra service.
  `create table if not exists files (
    id text primary key,
    customer_id text,
    name text not null,
    ext text not null default '',
    mime text not null default 'application/octet-stream',
    size integer not null,
    sha256 text not null,
    bytes bytea not null,
    legacy_path text,
    deleted boolean not null default false,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists files_customer_idx on files (customer_id)`,

  // Keys for the Copilot agent (or any other assistant). Only a hash is
  // stored; switching one off is "revoked_at = now()".
  `create table if not exists agent_keys (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    key_hash text not null unique,
    can_write boolean not null default true,
    created_at timestamptz not null default now(),
    last_used_at timestamptz,
    revoked_at timestamptz
  )`,
];

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const statement of statements) {
    await sql.query(statement);
  }
  console.log(`[migrate] Database ready (${statements.length} statements).`);
}
