import type { CreditedStudyFocus } from "./types.ts";
import { isCalendarDate } from "./study-records.ts";

/** Deduplicate by stable ledger ID. Conflicting copies are excluded, not guessed. */
export function normalizeCreditedStudyFocus(records: readonly CreditedStudyFocus[]): CreditedStudyFocus[] {
  const byId = new Map<string, CreditedStudyFocus>();
  const conflicts = new Set<string>();
  for (const row of records) {
    if (!row.id || !row.id.trim() || !row.goalId || !row.goalId.trim() ||
        !isCalendarDate(row.localDate) || !Number.isSafeInteger(row.creditedSeconds) ||
        row.creditedSeconds <= 0 || conflicts.has(row.id)) continue;
    const prior = byId.get(row.id);
    if (prior && (prior.goalId !== row.goalId || prior.localDate !== row.localDate ||
        prior.creditedSeconds !== row.creditedSeconds)) {
      byId.delete(row.id);
      conflicts.add(row.id);
    } else if (!prior) byId.set(row.id, { ...row });
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}
