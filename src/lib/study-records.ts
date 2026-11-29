import type { FocusSession, LearningGoal } from "./types.ts";

export function isCalendarDate(key: unknown): key is string {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const value = Date.parse(key + "T00:00:00Z");
  return Number.isFinite(value) && new Date(value).toISOString().slice(0, 10) === key;
}

export function hasCompletedFocus(session: FocusSession): boolean {
  // A break reuses the same focus record; completedAt always refers to
  // the confirmed focus completion, even while its break is running.
  return session.completedAt !== null &&
    Number.isFinite(Date.parse(session.completedAt)) &&
    (session.phase === "break"
      ? session.status === "active" || session.status === "completed"
      : session.phase === "focus" && session.status === "completed") &&
    Number.isFinite(session.focusMinutes) && session.focusMinutes > 0;
}

/** Shared admission rule: the planner must not advertise work the generator will reject. */
export function referencePlanningIssue(goal: LearningGoal): string | null {
  if (!goal.referenceFiles.length) return null;
  if (goal.referenceFiles.some((file) => file.status === "extracting")) {
    return "Reference files are still being read. Wait for processing to finish before generating the mission.";
  }
  if (!goal.referenceFiles.some((file) => file.status === "ready" && file.extractedText.trim())) {
    return "The connected files do not contain enough readable course detail to build an accurate mission. Replace the failed file or add a clearer syllabus, assignment, lecture note, or practice sheet.";
  }
  return null;
}
