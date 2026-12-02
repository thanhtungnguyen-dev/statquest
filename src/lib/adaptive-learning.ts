import { classifyLearningOutcome, missionKindForTopic } from "./learning-map.ts";
import { normalizeCreditedStudyFocus } from "./credited-study-focus.ts";
import { studyDateKey, missionStudyDay, feedbackStudyDay } from "./study-calendar.ts";
import { hasCompletedFocus, isCalendarDate, referencePlanningIssue } from "./study-records.ts";
import type {
  CourseDetail,
  DailyMission,
  LearnerMood,
  LearningGoal,
  LearningTopic,
  MissionDifficulty,
  MissionKind,
  LearningPlanningState,
} from "./types.ts";

export type AdaptiveTarget = {
  goalId: string;
  topicId: string;
  topicTitle: string;
  kind: MissionKind;
  difficulty: MissionDifficulty;
  estimatedMinutes: number;
  reasons: string[];
  priority?: "urgent" | "required";
};

type RankedTarget = AdaptiveTarget & { score: number };

function compareRankedTargets(a: RankedTarget, b: RankedTarget): number {
  const band = (target: RankedTarget) => target.priority === "urgent" ? 2 : target.priority === "required" ? 1 : 0;
  return band(a) - band(b) || a.score - b.score;
}

function learnerFacingTarget(target: RankedTarget): AdaptiveTarget {
  return {
    goalId: target.goalId,
    topicId: target.topicId,
    topicTitle: target.topicTitle,
    kind: target.kind,
    difficulty: target.difficulty,
    estimatedMinutes: target.estimatedMinutes,
    reasons: target.reasons,
    ...(target.priority ? { priority: target.priority } : {}),
  };
}

function dateFromKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function daysFrom(today: string, target: string): number {
  if (!isCalendarDate(today) || !isCalendarDate(target)) return NaN;
  // Calendar days, independent of daylight-saving changes.
  const ordinal = (key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, day) / 86_400_000;
  };
  return ordinal(target) - ordinal(today);
}

const POLICY = {
  cooldownDays: 2,
  overdueCap: 45,
  inactivityCap: 24,
  weak: 160,
  unseen: 120,
  learning: 100,
  review: 220,
  urgentDays: 2,
  budgetPenalty: 35,
  repeatedSkipPenalty: 12,
  maxSkipPenalty: 36,
  recoveryBoost: 20,
} as const;

type GoalHistory = {
  lastCompletion: Map<string, string>;
  latestActivity: string | null;
  studyDays: Set<string>;
  latestReview: LearningPlanningState["weeklyReviews"][number] | null;
  latestCompletedMission: Map<string, DailyMission>;
  skipsToday: Map<string, number>;
  deferredTopicsToday: Set<string>;
  focusMinutesToday: number;
  completedMissionToday: boolean;
  completedSourceFacts: Set<string>;
};

function indexHistory(state: LearningPlanningState, today: string): Map<string, GoalHistory> {
  const index = new Map<string, GoalHistory>();
  const bounds = weekBounds(today);
  const get = (id: string): GoalHistory => {
    let entry = index.get(id);
    if (!entry) {
      entry = {
        lastCompletion: new Map(), latestActivity: null, studyDays: new Set(), latestReview: null,
        latestCompletedMission: new Map(), skipsToday: new Map(), deferredTopicsToday: new Set(), focusMinutesToday: 0, completedMissionToday: false, completedSourceFacts: new Set(),
      };
      index.set(id, entry);
    }
    return entry;
  };
  const record = (id: string, date: string, topicId?: string | null) => {
    if (!isCalendarDate(date) || date > today) return;
    const entry = get(id);
    if (!entry.latestActivity || date > entry.latestActivity) entry.latestActivity = date;
    if (date >= bounds.start && date <= bounds.end) entry.studyDays.add(date);
    if (topicId && date > (entry.lastCompletion.get(topicId) ?? "")) entry.lastCompletion.set(topicId, date);
  };
  for (const mission of state.missions) {
    if (mission.status === "abandoned" && mission.topicId && mission.carryoverDecision === "skipped" && mission.deferredDay === today) {
      get(mission.goalId).deferredTopicsToday.add(mission.topicId);
    }
    if (mission.status === "abandoned" && mission.topicId && (mission.deferredDay ?? mission.date) === today) {
      const entry = get(mission.goalId);
      entry.skipsToday.set(mission.topicId, (entry.skipsToday.get(mission.topicId) ?? 0) + 1);
    }
    if (mission.status !== "completed") continue;
    const date = missionStudyDay(mission, state.studyCalendar);
    record(mission.goalId, date, mission.topicId);
    if (!isCalendarDate(date) || date > today) continue;
    const entry = get(mission.goalId);
    if (date === today) entry.completedMissionToday = true;
    const primary = mission.sourceReferences[0];
    if (mission.learningTargetKey?.startsWith("source:") && primary) {
      entry.completedSourceFacts.add(sourceKey(primary.fileId, primary.excerpt));
    }
    if (!mission.topicId) continue;
    const previous = entry.latestCompletedMission.get(mission.topicId);
    const stamp = mission.completedAt ?? mission.date;
    const previousStamp = previous?.completedAt ?? previous?.date ?? "";
    if (!previous || stamp > previousStamp || (stamp === previousStamp && mission.id < previous.id)) {
      entry.latestCompletedMission.set(mission.topicId, mission);
    }
  }
  if (state.creditedFocus !== undefined) {
    // The host ledger is the sole source of credit in portable mode.
    // Accumulate seconds before converting so split short sessions are not lost.
    const secondsToday = new Map<string, number>();
    for (const credit of normalizeCreditedStudyFocus(state.creditedFocus)) {
      if (credit.localDate > today) continue;
      record(credit.goalId, credit.localDate);
      if (credit.localDate === today) {
        const seconds = (secondsToday.get(credit.goalId) ?? 0) + credit.creditedSeconds;
        secondsToday.set(credit.goalId, Math.min(Number.MAX_SAFE_INTEGER, seconds));
      }
    }
    for (const [goalId, seconds] of secondsToday) get(goalId).focusMinutesToday = Math.floor(seconds / 60);
  } else {
    for (const session of state.focusSessions ?? []) {
      if (session.goalId && session.completedAt && hasCompletedFocus(session)) {
        const date = studyDateKey(session.completedAt, state.studyCalendar);
        record(session.goalId, date);
        if (date === today && Number.isFinite(session.focusMinutes) && session.focusMinutes > 0) {
          get(session.goalId).focusMinutesToday += session.focusMinutes;
        }
      }
    }
  }
  for (const review of state.weeklyReviews) {
    if (!review.goalId || !Number.isFinite(Date.parse(review.createdAt)) || studyDateKey(review.createdAt, state.studyCalendar) > today) continue;
    const entry = get(review.goalId);
    const previous = entry.latestReview;
    if (!previous || review.createdAt > previous.createdAt ||
        (review.createdAt === previous.createdAt && (review.weekStart > previous.weekStart ||
          (review.weekStart === previous.weekStart && review.id < previous.id)))) {
      entry.latestReview = review;
    }
  }
  return index;
}

function weekBounds(today: string): { start: string; end: string } {
  const start = dateFromKey(today);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

export function weeklyStudyDayCount(
  state: LearningPlanningState,
  goalId: string,
  today: string,
): number {
  return isCalendarDate(today) ? indexHistory(state, today).get(goalId)?.studyDays.size ?? 0 : 0;
}

export type WeeklySchedulePressure = {
  completedDays: number;
  targetDays: number;
  remainingTargetDays: number;
  remainingCalendarDays: number;
  score: number;
  reason: string | null;
};

export function weeklySchedulePressure(
  state: LearningPlanningState,
  goal: LearningGoal,
  today: string,
): WeeklySchedulePressure {
  return schedulePressure(goal, today, weeklyStudyDayCount(state, goal.id, today));
}

function schedulePressure(
  goal: LearningGoal,
  today: string,
  completedDays: number,
): WeeklySchedulePressure {
  const remainingTargetDays = Math.max(0, goal.daysPerWeek - completedDays);
  const remainingCalendarDays = 7 - ((dateFromKey(today).getUTCDay() + 6) % 7);
  if (remainingTargetDays === 0) {
    return {
      completedDays,
      targetDays: goal.daysPerWeek,
      remainingTargetDays,
      remainingCalendarDays,
      score: 0,
      reason: null,
    };
  }
  const tight = remainingTargetDays >= remainingCalendarDays;
  return {
    completedDays,
    targetDays: goal.daysPerWeek,
    remainingTargetDays,
    remainingCalendarDays,
    score: tight ? 12 : 4,
    reason:
      remainingTargetDays === 1
        ? "One more study day supports your weekly target"
        : `${remainingTargetDays} study days remaining this week`,
  };
}

function detailIndex(detail: CourseDetail): number | null {
  const match = detail.id.match(/:(\d+):(?:topic|outcome|task|assessment)$/);
  return match ? Number(match[1]) : null;
}

type UpcomingAssessment = { detail: CourseDetail; days: number };
type AssessmentIndex = {
  topicPositions: Map<string, number[]>;
  assessments: Map<string, Map<number, UpcomingAssessment[]>>;
  taskKeys: Set<string>;
  taskDeadlines: Map<string, number>;
};

function sourceKey(fileId: string, excerpt: string): string {
  return JSON.stringify([fileId, excerpt]);
}

function indexAssessments(goal: LearningGoal, today: string): AssessmentIndex {
  const topicPositions = new Map<string, number[]>();
  const assessments = new Map<string, Map<number, UpcomingAssessment[]>>();
  const taskKeys = new Set<string>();
  const taskDeadlines = new Map<string, number>();
  for (const detail of goal.courseDetails) {
    if (!detail.confirmed) continue;
    const { fileId, excerpt } = detail.sourceReference;
    if (detail.kind === "task") {
      const key = sourceKey(fileId, excerpt);
      taskKeys.add(key);
      if (isCalendarDate(detail.date)) {
        const days = daysFrom(today, detail.date);
        if (Number.isFinite(days)) taskDeadlines.set(key, Math.min(days, taskDeadlines.get(key) ?? Infinity));
      }
    }
    const position = detailIndex(detail);
    if (position === null) continue;
    if (detail.kind !== "assessment") {
      const key = sourceKey(fileId, excerpt);
      const positions = topicPositions.get(key) ?? [];
      positions.push(position);
      topicPositions.set(key, positions);
      continue;
    }
    if (!detail.date) continue;
    const days = daysFrom(today, detail.date);
    if (!Number.isFinite(days) || days < 0 || days > 14) continue;
    const byPosition = assessments.get(fileId) ?? new Map<number, UpcomingAssessment[]>();
    const candidates = byPosition.get(position) ?? [];
    candidates.push({ detail, days });
    byPosition.set(position, candidates);
    assessments.set(fileId, byPosition);
  }
  return { topicPositions, assessments, taskKeys, taskDeadlines };
}

function assessmentForTopic(
  topic: LearningTopic,
  index: AssessmentIndex,
): UpcomingAssessment | null {
  let best: UpcomingAssessment | null = null;
  for (const reference of topic.sourceReferences) {
    const positions = index.topicPositions.get(sourceKey(reference.fileId, reference.excerpt)) ?? [];
    const assessments = index.assessments.get(reference.fileId);
    if (!assessments) continue;
    // Local proximity is a heuristic, but positions are comparable only
    // within the same document. Inspect every confirmed topic reference.
    for (const position of positions) {
      for (let offset = -3; offset <= 3; offset += 1) {
        for (const candidate of assessments.get(position + offset) ?? []) {
          if (!best || candidate.days < best.days ||
            (candidate.days === best.days && candidate.detail.id.localeCompare(best.detail.id) < 0)) {
            best = candidate;
          }
        }
      }
    }
  }
  return best;
}

export function isConfirmedTaskTopic(goal: LearningGoal, topic: LearningTopic): boolean {
  return goal.courseDetails.some((detail) => detail.confirmed && detail.kind === "task" &&
    topic.sourceReferences.some((reference) =>
      reference.fileId === detail.sourceReference.fileId && reference.excerpt === detail.sourceReference.excerpt));
}

export function planningTopics(goal: LearningGoal): LearningTopic[] {
  const topics = goal.learningTopics ?? [];
  const confirmed = new Set(goal.courseDetails.filter((detail) => detail.confirmed)
    .map((detail) => sourceKey(detail.sourceReference.fileId, detail.sourceReference.excerpt)));
  // Historical source-linked topics remain stored but cannot drive a new
  // course-specific recommendation after their confirmation is removed.
  const eligible = goal.courseContextReviewed ? topics.filter((topic) =>
    topic.sourceReferences.length === 0 || topic.sourceReferences.some((reference) =>
      confirmed.has(sourceKey(reference.fileId, reference.excerpt)))) : topics;
  const placeholderId = "learning-topic:" + goal.id + ":subject";
  if (!eligible.some((topic) => topic.id !== placeholderId && topic.sourceReferences.length > 0)) return eligible;
  return eligible.filter((topic) => topic.id !== placeholderId || topic.attemptCount > 0);
}

function normalizedWords(value: string): string[] {
  return value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function reviewMatchesTopic(reviewText: string, topic: LearningTopic): boolean {
  const words = topic.title.toLocaleLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const reviewWords = new Set(normalizedWords(reviewText));
  return words.some((word) => reviewWords.has(word));
}

function shiftDifficulty(
  difficulty: MissionDifficulty,
  amount: -1 | 0 | 1,
): MissionDifficulty {
  const order: MissionDifficulty[] = ["easy", "medium", "hard"];
  const index = order.indexOf(difficulty);
  return order[Math.min(2, Math.max(0, index + amount))];
}

export function cognitiveDifficultyForTarget(
  goal: LearningGoal,
  topic: LearningTopic,
  kind: MissionKind,
  mood: LearnerMood,
  moreChallenge = false,
): MissionDifficulty {
  let difficulty: MissionDifficulty =
    goal.currentLevel === "beginner"
      ? "easy"
      : goal.currentLevel === "advanced"
        ? "hard"
        : "medium";
  if (topic.status === "weak" || mood === "struggling" || mood === "tired") {
    difficulty = shiftDifficulty(difficulty, -1);
  }
  if (kind === "apply") difficulty = shiftDifficulty(difficulty, 1);
  if (moreChallenge) difficulty = shiftDifficulty(difficulty, 1);
  return difficulty;
}

function rankTopic(
  state: LearningPlanningState,
  goal: LearningGoal,
  topic: LearningTopic,
  today: string,
  history: GoalHistory | undefined,
  assessmentIndex: AssessmentIndex,
  automatic = false,
): RankedTarget | null {
  const oneOffTask = topic.sourceReferences.some((reference) =>
    assessmentIndex.taskKeys.has(sourceKey(reference.fileId, reference.excerpt)));
  if (oneOffTask && topic.sourceReferences.some((reference) =>
      history?.completedSourceFacts.has(sourceKey(reference.fileId, reference.excerpt)))) return null;
  const assessment = assessmentForTopic(topic, assessmentIndex);
  const deadlineDays = goal.deadline ? daysFrom(today, goal.deadline) : Infinity;
  const taskDays = Math.min(Infinity, ...topic.sourceReferences.map(reference =>
    assessmentIndex.taskDeadlines.get(sourceKey(reference.fileId, reference.excerpt)) ?? Infinity));
  const urgent = (assessment && assessment.days <= POLICY.urgentDays) ||
    (deadlineDays >= 0 && deadlineDays <= POLICY.urgentDays) ||
    (oneOffTask && taskDays <= POLICY.urgentDays);
  if (automatic && history?.deferredTopicsToday.has(topic.id) && !urgent && !oneOffTask) return null;
  const latest = history?.latestCompletedMission.get(topic.id);
  const outcome = latest?.feedback && isCalendarDate(feedbackStudyDay(latest.feedback, state.studyCalendar)) && feedbackStudyDay(latest.feedback, state.studyCalendar) <= today
    ? classifyLearningOutcome(latest.feedback) : null;
  const scheduledKind: MissionKind = oneOffTask ? "practice" : missionKindForTopic(topic, today);
  const recentDate = history?.lastCompletion.get(topic.id) ?? null;
  const elapsed = recentDate === null ? Infinity : daysFrom(recentDate, today);
  const dueDate = topic.nextReviewDate ? daysFrom(today, topic.nextReviewDate) : Infinity;
  // A completed due review must not immediately reappear while feedback is
  // pending. Deliberate extra work remains available via explicit generation.
  if (elapsed === 0) return null;
  if (scheduledKind !== "review" && elapsed <= POLICY.cooldownDays &&
      !(urgent && elapsed >= 1 && (topic.status === "weak" || topic.status === "learning"))) return null;
  // Protect retention spacing when a high-mastery topic is not due. An
  // imminent assessment or goal deadline may justify an early retrieval.
  if (!oneOffTask && (topic.status === "comfortable" || topic.status === "mastered") &&
      dueDate > 0 && Number.isFinite(dueDate) && !urgent) return null;
  const kind: MissionKind = !oneOffTask && scheduledKind !== "review" &&
    (topic.status === "comfortable" || topic.status === "mastered") && urgent &&
    Number.isFinite(dueDate) && dueDate > 0 ? "review" : scheduledKind;

  let score = 0;
  const reasons: string[] = [];
  if (oneOffTask) {
    score += 175;
    reasons.push("A confirmed course requirement still needs completion");
    if (taskDays <= POLICY.urgentDays) {
      reasons.unshift(taskDays < 0 ? "Confirmed coursework is overdue" : taskDays === 0 ? "Confirmed coursework is due today" : `Confirmed coursework is due in ${taskDays} days`);
    }
  } else if (scheduledKind === "review" && topic.nextReviewDate) {
    const overdue = Math.max(0, -daysFrom(today, topic.nextReviewDate));
    score += POLICY.review + Math.min(POLICY.overdueCap, overdue);
    reasons.push(overdue > 0 ? `Review overdue by ${overdue} days` : "Review due today");
  } else if (kind === "review") {
    score += 95;
    reasons.push("An upcoming deadline justifies early retrieval");
  } else if (topic.status === "weak") {
    score += POLICY.weak;
    reasons.push("You found this difficult last time");
  } else if (topic.status === "unseen") {
    score += POLICY.unseen;
    reasons.push("This topic has not been studied yet");
  } else if (topic.status === "learning") {
    score += POLICY.learning + Math.round((100 - topic.mastery) / 5);
    reasons.push("More practice will strengthen this topic");
  } else {
    // Mastered topics should not crowd out weak or unseen material.
    score += 60 + Math.round((100 - topic.mastery) / 2);
    reasons.push("Apply what you already know");
  }

  if (assessment) {
    // Preparation is most valuable where understanding is incomplete.
    score += 150 - assessment.days * 7 + Math.round((100 - topic.mastery) * 0.3);
    const label =
      assessment.detail.title.match(/\b(?:quiz|exam|test|midterm|final|assignment|project)\b/i)?.[0] ??
      "Assessment";
    reasons.unshift(`${label} ${assessment.days === 0 ? "today" : `in ${assessment.days} days`}`);
  } else if (goal.deadline) {
    if (deadlineDays >= 0 && deadlineDays <= 14) {
      score += 90 - deadlineDays * 4;
      reasons.push(deadlineDays === 0 ? "Goal deadline today" : `Goal deadline in ${deadlineDays} days`);
    }
  }

  if (outcome === "weak" || outcome === "assisted") {
    score += outcome === "weak" ? POLICY.recoveryBoost : 10;
    reasons.push("Recent feedback suggests targeted reinforcement");
  }
  const skipped = history?.skipsToday.get(topic.id) ?? 0;
  if (skipped > 0 && !urgent) {
    score -= Math.min(POLICY.maxSkipPenalty, skipped * POLICY.repeatedSkipPenalty);
  }
  const minutesToday = history?.focusMinutesToday ?? 0;
  const goalRemaining = Math.max(0, goal.minutesPerDay - minutesToday);
  const budget = state.workspaceFocusBudget;
  const workspaceRemaining = automatic && budget?.localDate === today &&
    Number.isSafeInteger(budget.targetSeconds) && budget.targetSeconds > 0 &&
    Number.isSafeInteger(budget.creditedSeconds) && budget.creditedSeconds >= 0
    ? Math.max(0, Math.ceil((budget.targetSeconds - budget.creditedSeconds) / 60)) : null;
  const remaining = workspaceRemaining === null ? goalRemaining : Math.min(goalRemaining, workspaceRemaining);
  // A finished mission is sufficient for routine daily work, even without a timer.
  // Required coursework, due reviews and imminent assessments remain eligible.
  if (automatic && (remaining === 0 || history?.completedMissionToday) && !urgent && !oneOffTask && kind !== "review") return null;
  if (remaining === 0 && !urgent && scheduledKind !== "review") {
    score -= POLICY.budgetPenalty;
  }
  const latestReview = history?.latestReview;
  if (latestReview && reviewMatchesTopic(latestReview.nextFocus, topic)) {
    score += 35;
    reasons.push("Your weekly review points here");
  }

  const schedule = schedulePressure(goal, today, history?.studyDays.size ?? 0);
  if (schedule.reason) {
    score += schedule.score;
    reasons.push(schedule.reason);
  }

  const lastActivity = history?.latestActivity ?? (goal.createdAt ? studyDateKey(goal.createdAt, state.studyCalendar) : today);
  const inactivity = Math.max(0, daysFrom(lastActivity, today));
  if (Number.isFinite(inactivity) && inactivity >= 3) {
    score += Math.min(POLICY.inactivityCap, inactivity * 3);
    reasons.push("This goal has not had recent study time");
  }

  const mood = state.moodDate === today ? state.mood : "moderate";
  // Shorten the next block after recorded focus work, without changing
  // the saved daily goal. When the budget is spent, urgent/due work is
  // still available as a small optional block.
  const estimatedMinutes = remaining < goal.minutesPerDay
    ? Math.min(goal.minutesPerDay, Math.max(15, remaining))
    : goal.minutesPerDay;
  if (estimatedMinutes < goal.minutesPerDay) {
    reasons.splice(Math.min(2, reasons.length), 0, remaining >= 15
      ? `${remaining} minutes remain in your recorded daily focus budget`
      : "Your daily focus target is nearly met; this is a short optional block");
  }
  let difficulty = cognitiveDifficultyForTarget(goal, topic, kind, mood);
  if (outcome === "weak" && topic.status !== "weak" && mood !== "tired" && mood !== "struggling") {
    difficulty = shiftDifficulty(difficulty, -1);
  }
  return {
    goalId: goal.id,
    topicId: topic.id,
    topicTitle: topic.title,
    kind,
    difficulty,
    estimatedMinutes,
    reasons: [...new Set(reasons)].slice(0, 3),
    ...(state.prioritizeUrgentWork && automatic && (urgent || oneOffTask)
      ? { priority: urgent ? "urgent" as const : "required" as const } : {}),
    score,
  };
}

function bestForGoal(
  state: LearningPlanningState,
  goal: LearningGoal,
  today: string,
  history: GoalHistory | undefined,
  excludeTopicId?: string,
  automatic = false,
): RankedTarget | null {
  if (!isCalendarDate(today) || referencePlanningIssue(goal)) return null;
  let best: RankedTarget | null = null;
  const assessments = indexAssessments(goal, today);
  const orderFor = (topic: LearningTopic) => {
    let position = Infinity;
    for (const reference of topic.sourceReferences) {
      for (const index of assessments.topicPositions.get(sourceKey(reference.fileId, reference.excerpt)) ?? []) {
        position = Math.min(position, index);
      }
    }
    return position;
  };
  let bestOrder = Infinity;
  for (const topic of planningTopics(goal)) {
    if (topic.id === excludeTopicId) continue;
    const candidate = rankTopic(state, goal, topic, today, history, assessments, automatic);
    const order = orderFor(topic);
    if (candidate && (!best || compareRankedTargets(candidate, best) > 0 ||
      (compareRankedTargets(candidate, best) === 0 && (order < bestOrder ||
        (order === bestOrder && candidate.topicId.localeCompare(best.topicId) < 0))))) {
      best = candidate;
      bestOrder = order;
    }
  }
  return best;
}

export function selectNextTargetForGoal(
  state: LearningPlanningState,
  goalId: string,
  today: string,
  excludeTopicId?: string,
  automatic = false,
): AdaptiveTarget | null {
  if (!isCalendarDate(today)) return null;
  const goal = state.goals.find((candidate) => candidate.id === goalId && candidate.status === "active");
  if (!goal) return null;
  const ranked = bestForGoal(state, goal, today, indexHistory(state, today).get(goal.id), excludeTopicId, automatic);
  return ranked ? learnerFacingTarget(ranked) : null;
}

export function recommendNextTarget(
  state: LearningPlanningState,
  today: string,
): AdaptiveTarget | null {
  if (!isCalendarDate(today)) return null;
  const activeMissions = state.missions.filter((mission) => mission.status === "active");
  if (activeMissions.length >= 5) return null;
  const busyGoals = new Set(activeMissions.map((mission) => mission.goalId));
  const history = indexHistory(state, today);
  let best: RankedTarget | null = null;
  let bestPosition = Infinity;
  for (const goal of state.goals) {
    if (goal.status !== "active" || busyGoals.has(goal.id)) continue;
    const target = bestForGoal(state, goal, today, history.get(goal.id), undefined, true);
    if (!target) continue;
    if (!best || compareRankedTargets(target, best) > 0 ||
      (compareRankedTargets(target, best) === 0 && (goal.position < bestPosition ||
        (goal.position === bestPosition && (target.topicId.localeCompare(best.topicId) < 0 ||
          (target.topicId === best.topicId && target.goalId.localeCompare(best.goalId) < 0)))))) {
      best = target;
      bestPosition = goal.position;
    }
  }
  return best ? learnerFacingTarget(best) : null;
}

/** Count actionable due reviews using the same candidate eligibility as ranking. */
export function countDueReviewTargets(state: LearningPlanningState, today: string): number {
  if (!isCalendarDate(today)) return 0;
  const history = indexHistory(state, today);
  let count = 0;
  for (const goal of state.goals) {
    if (goal.status !== "active" || referencePlanningIssue(goal)) continue;
    const assessments = indexAssessments(goal, today);
    for (const topic of planningTopics(goal)) {
      if (missionKindForTopic(topic, today) !== "review") continue;
      const candidate = rankTopic(state, goal, topic, today, history.get(goal.id), assessments);
      if (candidate?.kind === "review") count += 1;
    }
  }
  return count;
}
