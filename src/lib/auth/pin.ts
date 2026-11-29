import { db } from "@/lib/db";

/** After this many wrong PINs in a row, lock briefly (same as Kitchen Table). */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
export const MIN_PIN_LENGTH = 4;
export const MAX_PIN_LENGTH = 12;

export function pinProblem(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return "Use numbers only.";
  if (pin.length < MIN_PIN_LENGTH) return `Use at least ${MIN_PIN_LENGTH} digits.`;
  if (pin.length > MAX_PIN_LENGTH) return `Use at most ${MAX_PIN_LENGTH} digits.`;
  return null;
}

export function lockMessage(lockedUntil: unknown): string | null {
  if (!lockedUntil) return null;
  const until = new Date(lockedUntil as string);
  if (until <= new Date()) return null;
  const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
  return `Too many wrong tries. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export async function recordFailedAttempt(): Promise<string | null> {
  const [row] = await db()`
    update owner set
      failed_pin_attempts = case
        when failed_pin_attempts + 1 >= ${MAX_FAILED_ATTEMPTS} then 0
        else failed_pin_attempts + 1 end,
      locked_until = case
        when failed_pin_attempts + 1 >= ${MAX_FAILED_ATTEMPTS}
          then now() + make_interval(mins => ${LOCK_MINUTES})
        else locked_until end
    where id = 1
    returning locked_until
  `;
  return lockMessage(row?.locked_until);
}

export async function clearFailedAttempts() {
  await db()`update owner set failed_pin_attempts = 0, locked_until = null where id = 1`;
}
