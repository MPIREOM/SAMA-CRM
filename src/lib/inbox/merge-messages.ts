import type { Message } from "@/lib/database.types";

/**
 * Rows read again from the database, laid over what the page already shows:
 * new ones are added, known ones refreshed, nothing is dropped. Returns the
 * same array when nothing changed, so the page does not redraw.
 */
export function mergeMessages(shown: Message[], fresh: Message[]): Message[] {
  const byId = new Map(fresh.map((m) => [m.id, m]));
  let changed = false;
  const next = shown.map((m) => {
    const f = byId.get(m.id);
    if (!f) return m;
    byId.delete(m.id);
    if (f.status === m.status && f.body === m.body) return m;
    changed = true;
    return f;
  });
  if (byId.size === 0) return changed ? next : shown;
  return [...next, ...Array.from(byId.values())];
}
