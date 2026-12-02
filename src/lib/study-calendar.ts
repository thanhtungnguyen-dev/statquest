import type { DailyMission, MissionFeedback, LearningTopic, StudyCalendar } from "./types.ts";
import { isCalendarDate } from "./study-records.ts";

export function validateStudyCalendar(calendar: StudyCalendar | undefined): void {
  if (calendar === undefined || calendar.mode === "auto") return;
  if (calendar.mode !== "offset" || !Number.isInteger(calendar.minutes) ||
    calendar.minutes < -720 || calendar.minutes > 840) throw new Error("Invalid study calendar offset.");
}

/** Matches LockIn dateKeyFrom: system local time or fixed offset, never inferred city DST. */
export function studyDateKey(timestamp: string, calendar?: StudyCalendar): string {
  validateStudyCalendar(calendar);
  const ms = Date.parse(timestamp);
  if (!Number.isFinite(ms)) return "";
  const fixed = calendar?.mode === "offset";
  const date = new Date(ms + (fixed ? calendar.minutes * 60_000 : 0));
  const year = fixed ? date.getUTCFullYear() : date.getFullYear();
  const month = (fixed ? date.getUTCMonth() : date.getMonth()) + 1;
  const day = fixed ? date.getUTCDate() : date.getDate();
  return String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}

export function addStudyDays(key: string, days: number): string {
  if (!isCalendarDate(key) || !Number.isInteger(days)) return "";
  const date = new Date(Date.parse(key + "T00:00:00Z") + days * 86_400_000);
  return date.toISOString().slice(0, 10);
}

export function missionStudyDay(mission: DailyMission, calendar?: StudyCalendar): string {
  if (mission.completedAt && !Number.isFinite(Date.parse(mission.completedAt))) return "";
  return isCalendarDate(mission.completedDay) ? mission.completedDay :
    mission.completedAt ? studyDateKey(mission.completedAt, calendar) : mission.date;
}

export function feedbackStudyDay(feedback: MissionFeedback, calendar?: StudyCalendar): string {
  if (!Number.isFinite(Date.parse(feedback.submittedAt))) return "";
  return isCalendarDate(feedback.submittedDay) ? feedback.submittedDay : studyDateKey(feedback.submittedAt, calendar);
}

export function topicStudyDay(topic: LearningTopic, calendar?: StudyCalendar): string {
  return isCalendarDate(topic.lastStudiedDay) ? topic.lastStudiedDay :
    topic.lastStudiedAt ? studyDateKey(topic.lastStudiedAt, calendar) : "";
}
