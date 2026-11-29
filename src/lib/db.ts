import {
  neon,
  neonConfig,
  type NeonQueryFunction,
} from "@neondatabase/serverless";

/**
 * Server-only Postgres access (Neon, over HTTPS). Every query in the app
 * goes through here. Never import this from a "use client" file.
 *
 * Vercel's Neon integration sets DATABASE_URL automatically when the
 * database is connected to the project.
 */
let client: NeonQueryFunction<false, false> | null = null;

export function db() {
  if (!client) {
    const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
    if (!url) {
      throw new Error(
        "DATABASE_URL is not set. Connect a Neon database to this project in Vercel (Storage tab).",
      );
    }
    // Local development/testing only: point at a local stand-in for
    // Neon's HTTP endpoint. Never set in Vercel.
    if (process.env.NEON_FETCH_ENDPOINT) {
      neonConfig.fetchEndpoint = process.env.NEON_FETCH_ENDPOINT;
    }
    client = neon(url);
  }
  return client;
}
