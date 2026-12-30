import "server-only";

import { createHash } from "node:crypto";

/** The same booking always gets the same id, and nobody can read the reference back from it. */
export function metaEventId(ref: string): string {
  const secret = process.env.BOOKING_TOKEN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "sama";
  return createHash("sha256").update(`meta|${ref}|${secret}`).digest("hex").slice(0, 24);
}
