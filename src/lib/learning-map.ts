import { addStudyDays, missionStudyDay, topicStudyDay, studyDateKey } from "./study-calendar.ts";
import type {
  CourseDetail,
  DailyMission,
  LearningGoal,
  LearningOutcomeQuality,
  LearningTopic,
  MissionFeedback,
  MissionKind,
  TopicMasteryStatus,
  StudyCalendar,
} from "./types.ts";

import { isCalendarDate } from "./study-records.ts";

function bounded(value: number, minimum = 0, maximum = 100): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

function topicStatus(
  mastery: number,
  attemptCount: number,
): TopicMasteryStatus {
  if (attemptCount === 0) return "unseen";
  if (mastery < 35) return "weak";
  if (mastery < 60) return "learning";
  if (mastery < 80) return "comfortable";
  return "mastered";
}

function defaultTopic(goalId: string, subject: string): LearningTopic {
  return {
    id: `learning-topic:${goalId}:subject`,
    title: subject.trim() || "Current learning goal",
    status: "unseen",
    mastery: 0,
    lastStudiedAt: null,
    nextReviewDate: null,
    attemptCount: 0,
    successCount: 0,
    sourceReferences: [],
  };
}

export function normalizeLearningTopics(
  goalId: string,
  subject: string,
  value: unknown,
): LearningTopic[] {
  if (!Array.isArray(value) || value.length === 0) {
    return [defaultTopic(goalId, subject)];
  }

  const topics = value.flatMap((candidate, index) => {
    if (!candidate || typeof candidate !== "object") return [];
    const raw = candidate as Partial<LearningTopic>;
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    if (!title) return [];
    const attemptCount = bounded(raw.attemptCount ?? 0, 0, Number.MAX_SAFE_INTEGER);
    const mastery = bounded(raw.mastery ?? 0);
    return [{
      id:
        typeof raw.id === "string" && raw.id
          ? raw.id
          : `learning-topic:${goalId}:legacy-${index}`,
      title,
      // A weak outcome can override a high historical mastery. Preserve that
      // explicit recovery state when reloading a profile.
      status: raw.status === "weak" && attemptCount > 0
        ? "weak"
        : topicStatus(mastery, attemptCount),
      mastery,
      lastStudiedAt:
        typeof raw.lastStudiedAt === "string" && Number.isFinite(Date.parse(raw.lastStudiedAt)) ? raw.lastStudiedAt : null,
      ...(isCalendarDate(raw.lastStudiedDay) ? { lastStudiedDay: raw.lastStudiedDay } : {}),
      nextReviewDate:
        isCalendarDate(raw.nextReviewDate) ? raw.nextReviewDate : null,
      ...(typeof raw.reviewAnchorDays === "number" && Number.isFinite(raw.reviewAnchorDays) &&
        raw.reviewAnchorDays >= 1 && raw.reviewAnchorDays <= 30
        ? { reviewAnchorDays: Math.round(raw.reviewAnchorDays) } : {}),
      attemptCount,
      successCount: bounded(
        raw.successCount ?? 0,
        0,
        Number.MAX_SAFE_INTEGER,
      ),
      sourceReferences: Array.isArray(raw.sourceReferences)
        ? raw.sourceReferences
        : [],
    } satisfies LearningTopic];
  });

  return topics.length > 0 ? topics : [defaultTopic(goalId, subject)];
}

export function normalizeCourseDetails(value: unknown): CourseDetail[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const raw = candidate as Partial<CourseDetail>;
    if (
      typeof raw.id !== "string" ||
      typeof raw.title !== "string" ||
      !["topic", "outcome", "task", "assessment"].includes(raw.kind ?? "") ||
      !raw.sourceReference
    ) {
      return [];
    }
    return [{
      id: raw.id,
      kind: raw.kind as CourseDetail["kind"],
      title: raw.title.trim(),
      date: isCalendarDate(raw.date) ? raw.date : null,
      confirmed: raw.confirmed === true,
      sourceReference: raw.sourceReference,
    }];
  });
}

export function syncLearningTopics(
  goalId: string,
  subject: string,
  current: LearningTopic[],
  courseDetails: CourseDetail[],
): LearningTopic[] {
  const normalized = normalizeLearningTopics(goalId, subject, current);
  const sourceKey = (reference: LearningTopic["sourceReferences"][number]) =>
    JSON.stringify([reference.fileId, reference.excerpt]);
  const taskKeys = new Set(courseDetails.filter((detail) => detail.kind === "task")
    .map((detail) => sourceKey(detail.sourceReference)));
  const taskTopic = (topic: LearningTopic) => /:task(?::v\d+)?$/.test(topic.id) ||
    topic.sourceReferences.some((reference) => taskKeys.has(sourceKey(reference)));
  const bySource = new Map<string, number>();
  const byTitle = new Map<string, number>();
  const keyFor = (isTask: boolean, reference: LearningTopic["sourceReferences"][number]) =>
    (isTask ? "task:" : "concept:") + sourceKey(reference);
  const usedIds = new Set(normalized.map((topic) => topic.id));
  const indexTopic = (topic: LearningTopic, index: number, isTask: boolean) => {
    for (const reference of topic.sourceReferences) {
      const key = keyFor(isTask, reference);
      if (!bySource.has(key)) bySource.set(key, index);
    }
    const title = topic.title.trim().toLocaleLowerCase();
    if (!isTask && !byTitle.has(title)) byTitle.set(title, index);
  };
  normalized.forEach((topic, index) => indexTopic(topic, index, taskTopic(topic)));
  for (const detail of courseDetails) {
    if (!detail.confirmed || detail.kind === "assessment" || !detail.title.trim()) continue;
    const isTask = detail.kind === "task";
    const key = detail.title.trim().toLocaleLowerCase();
    const exact = bySource.get(keyFor(isTask, detail.sourceReference));
    const existingIndex = exact ?? (isTask ? undefined : byTitle.get(key));
    if (existingIndex !== undefined) {
      const existing = normalized[existingIndex];
      const title = exact !== undefined && existing.sourceReferences.length === 1
        ? detail.title.trim() : existing.title;
      if (!isTask && title !== existing.title &&
          byTitle.get(existing.title.trim().toLocaleLowerCase()) === existingIndex) {
        byTitle.delete(existing.title.trim().toLocaleLowerCase());
      }
      const updated = {
        ...existing,
        title,
        sourceReferences: existing.sourceReferences.some((reference) =>
          sourceKey(reference) === sourceKey(detail.sourceReference))
          ? existing.sourceReferences : [...existing.sourceReferences, detail.sourceReference],
      };
      normalized[existingIndex] = updated;
      indexTopic(updated, existingIndex, isTask);
      continue;
    }
    const baseId = "learning-topic:" + detail.id;
    let id = baseId;
    let ordinal = 2;
    // A replaced document may reuse a line index. Never collide with a
    // historical topic ID or transfer its mastery to a different fact.
    while (usedIds.has(id)) id = baseId + ":v" + ordinal++;
    usedIds.add(id);
    const topic = {
      ...defaultTopic(goalId, detail.title),
      id,
      sourceReferences: [detail.sourceReference],
    };
    normalized.push(topic);
    indexTopic(topic, normalized.length - 1, isTask);
  }

  return normalized;
}

export function missionKindForTopic(
  topic: LearningTopic,
  today: string,
): MissionKind {
  if (
    topic.attemptCount > 0 &&
    isCalendarDate(topic.nextReviewDate) &&
    isCalendarDate(today) && topic.nextReviewDate <= today
  ) {
    return "review";
  }
  if (topic.status === "unseen") return "learn";
  if (topic.status === "weak" || topic.status === "learning") return "practice";
  return "apply";
}

export function quickMissionFeedback(quality: LearningOutcomeQuality, submittedAt: string): MissionFeedback {
  switch (quality) {
    case "weak": return { difficulty: "difficult", confidence: 2, reasons: [], submittedAt };
    case "assisted": return { difficulty: "about-right", confidence: 3, reasons: ["needed-hints"], submittedAt };
    case "success": return { difficulty: "about-right", confidence: 4, reasons: [], submittedAt };
    case "strong-success": return { difficulty: "about-right", confidence: 5, reasons: ["independent"], submittedAt };
  }
}

export function classifyLearningOutcome(
  feedback: MissionFeedback,
): LearningOutcomeQuality {
  if (
    feedback.difficulty === "difficult" ||
    feedback.confidence <= 2 ||
    feedback.reasons.includes("forgot-concepts") ||
    feedback.reasons.includes("ran-out-of-time")
  ) {
    return "weak";
  }
  if (
    feedback.reasons.includes("needed-hints") ||
    (feedback.reasons.includes("mistakes") &&
      !feedback.reasons.includes("independent"))
  ) {
    return "assisted";
  }
  if (
    feedback.confidence >= 4 &&
    feedback.reasons.includes("independent") &&
    !feedback.reasons.some((reason) =>
      ["forgot-concepts", "needed-hints", "mistakes", "ran-out-of-time"].includes(reason),
    )
  ) {
    return "strong-success";
  }
  return "success";
}

function masteryDelta(
  quality: LearningOutcomeQuality,
  feedback: MissionFeedback,
): number {
  const qualityDelta = {
    "strong-success": 14,
    success: 9,
    assisted: 3,
    weak: -6,
  }[quality];
  return qualityDelta + (feedback.difficulty === "too-easy" && quality !== "weak" ? 2 : 0);
}

function calendarDistance(from: string, to: string): number {
  const ordinal = (key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, day) / 86_400_000;
  };
  return ordinal(to) - ordinal(from);
}

function reviewSchedule(
  quality: LearningOutcomeQuality,
  topic: LearningTopic,
  studiedDate: string,
  sameDay: boolean,
  calendar?: StudyCalendar,
): { date: string; anchor: number } {
  const previous = topic.reviewAnchorDays ?? (topic.lastStudiedAt && topic.nextReviewDate
    ? calendarDistance(topicStudyDay(topic, calendar), topic.nextReviewDate) : 0);
  const anchor = Number.isFinite(previous) ? Math.max(0, Math.min(30, previous)) : 0;
  const schedule = (days: number) => ({ date: addStudyDays(studiedDate, days), anchor: days });
  if (quality === "weak") return schedule(1);
  if (quality === "assisted") {
    if (sameDay && topic.nextReviewDate && topic.nextReviewDate <= addStudyDays(studiedDate, 2) &&
        topic.nextReviewDate > studiedDate) return { date: topic.nextReviewDate, anchor: Math.max(1, anchor) };
    return schedule(2);
  }
  // Successful early retrieval never postpones the existing appointment.
  // Keep the original interval anchor so subsequent on-time review can
  // still grow it correctly, even after an intervening early practice.
  if (topic.nextReviewDate && topic.nextReviewDate > studiedDate) {
    return { date: topic.nextReviewDate, anchor: Math.max(1, anchor) };
  }
  if (sameDay) return schedule(1);
  if (quality === "success") return schedule(Math.max(3, Math.min(7, anchor + 1)));
  return schedule(anchor < 7 || topic.status === "weak" ? 7 : Math.min(30, anchor * 2));
}

export function applyFeedbackToGoal(
  goal: LearningGoal,
  mission: DailyMission,
  feedback: MissionFeedback,
  calendar?: StudyCalendar,
): LearningGoal {
  if (!mission.topicId || mission.goalId !== goal.id) return goal;
  const target = goal.learningTopics.find((topic) => topic.id === mission.topicId);
  if (!target) return goal;

  const studiedAt = mission.completedAt ?? feedback.submittedAt;
  const studiedTime = Date.parse(studiedAt);
  if (!Number.isFinite(studiedTime)) return goal;
  // Delayed feedback on older work must not overwrite a newer review schedule.
  if (target.lastStudiedAt && studiedTime < Date.parse(target.lastStudiedAt)) return goal;
  const studiedDate = mission.completedAt ? missionStudyDay(mission, calendar) : studyDateKey(studiedAt, calendar);
  if (!isCalendarDate(studiedDate)) return goal;
  const quality = classifyLearningOutcome(feedback);
  const sameDay = target.lastStudiedAt !== null && (topicStudyDay(target, calendar) === studiedDate ||
    studyDateKey(target.lastStudiedAt, calendar) === studyDateKey(studiedAt, calendar));
  const delta = masteryDelta(quality, feedback);
  // Repeated same-day successes are useful practice, not independent
  // retention evidence. Do not award repeated positive mastery gains.
  const mastery = bounded(target.mastery + (sameDay ? Math.min(0, delta) : delta));
  const successCount =
    target.successCount +
    (!sameDay && (quality === "success" || quality === "strong-success") ? 1 : 0);
  const schedule = reviewSchedule(quality, target, studiedDate, sameDay, calendar);

  return {
    ...goal,
    learningTopics: goal.learningTopics.map((topic) =>
      topic.id === target.id
        ? {
            ...topic,
            mastery,
            status:
              quality === "weak"
                ? "weak"
                : topicStatus(mastery, topic.attemptCount + 1),
            lastStudiedAt: studiedAt,
            ...(calendar !== undefined || target.lastStudiedDay !== undefined || mission.completedDay !== undefined ? { lastStudiedDay: studiedDate } : {}),
            nextReviewDate: schedule.date,
            reviewAnchorDays: schedule.anchor,
            attemptCount: topic.attemptCount + 1,
            successCount,
          }
        : topic,
    ),
  };
}

export function goalCompletionSummary(
  goal: LearningGoal,
  missions: DailyMission[],
  reviewCount: number,
): string {
  const completedMissions = missions.filter(
    (mission) => mission.goalId === goal.id && mission.status === "completed",
  ).length;
  const mastered = goal.learningTopics.filter(
    (topic) => topic.status === "mastered",
  ).length;
  return [
    `${completedMissions} completed mission${completedMissions === 1 ? "" : "s"}`,
    `${mastered} of ${goal.learningTopics.length} tracked topics mastered`,
    `${reviewCount} weekly review${reviewCount === 1 ? "" : "s"}`,
  ].join("\n");
}
