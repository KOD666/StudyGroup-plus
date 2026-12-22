import type { sql } from "drizzle-orm";
import type { DatabaseInstance } from "@/lib/db";

export type ExecuteFn = (query: ReturnType<typeof sql>) => Promise<unknown>;

/**
 * Safely extracts a bound `execute` function from a Drizzle database instance.
 * Returns `null` when `DATABASE_URL` is unconfigured (uninitialized Proxy) or in mocked unit tests.
 */
export function getExecuteFn(database: DatabaseInstance): ExecuteFn | null {
  try {
    const candidate = (database as unknown as { execute?: unknown })?.execute;
    return typeof candidate === "function"
      ? (candidate as ExecuteFn).bind(database)
      : null;
  } catch {
    // Unconfigured db Proxy throws when DATABASE_URL is absent in unit tests.
    return null;
  }
}

/**
 * Normalizes row arrays returned across Neon HTTP and Drizzle drivers.
 */
export function extractExecuteRows(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) {
    return raw as Array<Record<string, unknown>>;
  }
  const withRows = raw as { rows?: Array<Record<string, unknown>> } | null;
  return Array.isArray(withRows?.rows) ? withRows.rows : [];
}
