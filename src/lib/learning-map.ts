import type {
  CourseDetail,
  DailyMission,
  LearningGoal,
  LearningOutcomeQuality,
  LearningTopic,
  MissionFeedback,
  MissionKind,
  TopicMasteryStatus,
} from "./types.ts";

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
        typeof raw.lastStudiedAt === "string" ? raw.lastStudiedAt : null,
      nextReviewDate:
        typeof raw.nextReviewDate === "string" ? raw.nextReviewDate : null,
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
      date: typeof raw.date === "string" ? raw.date : null,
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
  const sourceMatches = (topic: LearningTopic, detail: CourseDetail) =>
    topic.sourceReferences.some((reference) => reference.fileId === detail.sourceReference.fileId &&
      reference.excerpt === detail.sourceReference.excerpt);
  const taskTopic = (topic: LearningTopic) => topic.id.includes(":task") ||
    courseDetails.some((detail) => detail.kind === "task" && sourceMatches(topic, detail));
  const usedIds = new Set(normalized.map((topic) => topic.id));

  for (const detail of courseDetails) {
    if (!detail.confirmed || detail.kind === "assessment" || !detail.title.trim()) continue;
    const isTask = detail.kind === "task";
    const key = detail.title.trim().toLocaleLowerCase();
    const exact = normalized.findIndex((topic) => sourceMatches(topic, detail) && taskTopic(topic) === isTask);
    const existingIndex = exact >= 0 ? exact : isTask ? -1 : normalized.findIndex((topic) =>
      !taskTopic(topic) && topic.title.toLocaleLowerCase() === key);
    if (existingIndex >= 0) {
      const existing = normalized[existingIndex];
      normalized[existingIndex] = {
        ...existing,
        title: exact >= 0 && existing.sourceReferences.length === 1 ? detail.title.trim() : existing.title,
        sourceReferences: sourceMatches(existing, detail)
          ? existing.sourceReferences : [...existing.sourceReferences, detail.sourceReference],
      };
      continue;
    }
    const baseId = "learning-topic:" + detail.id;
    let id = baseId;
    let ordinal = 2;
    // A replaced document may reuse a line index. Never collide with a
    // historical topic ID or transfer its mastery to a different fact.
    while (usedIds.has(id)) id = baseId + ":v" + ordinal++;
    usedIds.add(id);
    normalized.push({
      ...defaultTopic(goalId, detail.title),
      id,
      sourceReferences: [detail.sourceReference],
    });
  }

  return normalized;
}

export function missionKindForTopic(
  topic: LearningTopic,
  today: string,
): MissionKind {
  if (
    topic.attemptCount > 0 &&
    topic.nextReviewDate !== null &&
    topic.nextReviewDate <= today
  ) {
    return "review";
  }
  if (topic.status === "unseen") return "learn";
  if (topic.status === "weak" || topic.status === "learning") return "practice";
  return "apply";
}

function localDateKey(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addLocalDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return localDateKey(date.toISOString());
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

function reviewIntervalDays(
  quality: LearningOutcomeQuality,
  successCount: number,
  topic: LearningTopic,
  studiedDate: string,
): number {
  if (quality === "weak") return 1;
  if (quality === "assisted") return 2;
  if (quality === "success") return Math.min(7, 3 + successCount);

  // Use the previous successful interval, not lifetime success count.
  // A lapse or assisted result resets long intervals, and practicing
  // before a scheduled review cannot double the interval prematurely.
  const previous = topic.lastStudiedAt && topic.nextReviewDate
    ? calendarDistance(localDateKey(topic.lastStudiedAt), topic.nextReviewDate)
    : 0;
  if (!Number.isFinite(previous) || previous < 7 || topic.status === "weak") return 7;
  if (topic.nextReviewDate && topic.nextReviewDate > studiedDate) {
    return Math.max(1, Math.min(30, calendarDistance(studiedDate, topic.nextReviewDate)));
  }
  return Math.min(30, previous * 2);
}

export function applyFeedbackToGoal(
  goal: LearningGoal,
  mission: DailyMission,
  feedback: MissionFeedback,
): LearningGoal {
  if (!mission.topicId || mission.goalId !== goal.id) return goal;
  const target = goal.learningTopics.find((topic) => topic.id === mission.topicId);
  if (!target) return goal;

  const studiedAt = mission.completedAt ?? feedback.submittedAt;
  const studiedTime = Date.parse(studiedAt);
  if (!Number.isFinite(studiedTime)) return goal;
  // Delayed feedback on older work must not overwrite a newer review schedule.
  if (target.lastStudiedAt && studiedTime < Date.parse(target.lastStudiedAt)) return goal;
  const studiedDate = localDateKey(studiedAt);
  const quality = classifyLearningOutcome(feedback);
  const mastery = bounded(target.mastery + masteryDelta(quality, feedback));
  const successCount =
    target.successCount +
    (quality === "success" || quality === "strong-success" ? 1 : 0);
  const interval = reviewIntervalDays(quality, successCount, target, studiedDate);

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
            nextReviewDate: addLocalDays(studiedDate, interval),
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
