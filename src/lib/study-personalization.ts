import type { DailyMission, MissionFeedback, MissionFeedbackReason } from "./types.ts";
import { isCalendarDate } from "./study-records.ts";

type Obstacle = Exclude<MissionFeedbackReason, "independent">;
const OBSTACLES: Obstacle[] = ["forgot-concepts", "ran-out-of-time", "needed-hints", "mistakes"];
const WINDOW_DAYS = 28;
const MAX_STUDY_DAYS = 5;

export type StudyPersonalization = {
  latestFeedback: MissionFeedback | null;
  recurringObstacle: Obstacle | null;
  matchingDays: number;
  sampledDays: number;
};

function localKey(timestamp: string): string | null {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return null;
  return [String(date.getFullYear()).padStart(4, "0"), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function validFeedback(feedback: MissionFeedback): boolean {
  return [1, 2, 3, 4, 5].includes(feedback.confidence) &&
    ["too-easy", "about-right", "difficult"].includes(feedback.difficulty) &&
    Array.isArray(feedback.reasons) &&
    feedback.reasons.every(reason => reason === "independent" || OBSTACLES.includes(reason as Obstacle)) &&
    Number.isFinite(Date.parse(feedback.submittedAt));
}

/** Pure, bounded-history personalization. Count study days, not repeated same-day attempts. */
export function analyzeStudyHistory(
  missions: readonly DailyMission[], goalId: string, topicId: string | null, today: string,
): StudyPersonalization {
  const empty = { latestFeedback: null, recurringObstacle: null, matchingDays: 0, sampledDays: 0 };
  if (!isCalendarDate(today)) return empty;
  const rows = missions.flatMap(mission => {
    const feedback = mission.feedback;
    if (mission.goalId !== goalId || mission.topicId !== topicId ||
      mission.status !== "completed" || !feedback || !validFeedback(feedback) ||
      mission.evidencePolicy === "required" || mission.learningTargetKey?.startsWith("source:")) return [];
    const completed = mission.completedAt ? localKey(mission.completedAt) : mission.date;
    const feedbackDate = localKey(feedback.submittedAt);
    if (!isCalendarDate(completed) || !feedbackDate || completed > today || feedbackDate > today ||
      feedbackDate < completed ||
      (mission.completedAt && Date.parse(feedback.submittedAt) < Date.parse(mission.completedAt))) return [];
    const age = (Date.parse(today + "T00:00:00Z") - Date.parse(completed + "T00:00:00Z")) / 86_400_000;
    if (age >= WINDOW_DAYS) return [];
    return [{ day: completed, time: Date.parse(mission.completedAt ?? feedback.submittedAt), id: mission.id, feedback }];
  }).sort((a, b) => b.day.localeCompare(a.day) || b.time - a.time || a.id.localeCompare(b.id));

  const days = new Map<string, MissionFeedback>();
  for (const row of rows) {
    if (!days.has(row.day)) days.set(row.day, row.feedback);
    if (days.size >= MAX_STUDY_DAYS) break;
  }
  const samples = [...days.values()];
  const latestFeedback = samples[0] ?? null;
  if (!latestFeedback) return empty;
  const result: StudyPersonalization = { ...empty, latestFeedback, sampledDays: samples.length };

  // Recent success clears old obstacles; a new specific obstacle takes precedence.
  if (latestFeedback.confidence >= 4 && latestFeedback.difficulty !== "difficult" &&
      !OBSTACLES.some(reason => latestFeedback.reasons.includes(reason))) return result;
  const specific = OBSTACLES.filter(reason => latestFeedback.reasons.includes(reason));
  const genericDifficulty = latestFeedback.difficulty === "difficult" || latestFeedback.confidence <= 2;
  if (specific.length === 0 && !genericDifficulty) return result;
  const candidates = (specific.length ? specific : OBSTACLES).map(reason => ({
    reason, count: samples.filter(feedback => feedback.reasons.includes(reason)).length,
  })).sort((a, b) => b.count - a.count || OBSTACLES.indexOf(a.reason) - OBSTACLES.indexOf(b.reason));
  const best = candidates[0];
  if (best && best.count >= 2) {
    result.recurringObstacle = best.reason;
    result.matchingDays = best.count;
  }
  return result;
}
