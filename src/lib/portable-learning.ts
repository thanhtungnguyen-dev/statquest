/**
 * Versioned host-facing boundary. No React, Next.js, browser storage, camera,
 * XP ledger, Focus timer or network dependency.
 * Hosts persist results atomically and own all actual Focus accounting.
 */
import { countDueReviewTargets, isConfirmedTaskTopic, recommendNextTarget } from "./adaptive-learning.ts";
import { composeLearningMission, missionGenerationIssue, replaceActiveMissionInState, type LearnerContext } from "./mission-generator.ts";
import { applyMissionFeedbackInState, completeMission } from "./progress.ts";
import { isCalendarDate, referencePlanningIssue } from "./study-records.ts";
import { studyDateKey, validateStudyCalendar } from "./study-calendar.ts";
import { editMissionChecklist, type ChecklistAction, type ChecklistProtection } from "./mission-checklist.ts";
import type { DailyMission, LearningPlanningState, MissionAdjustment, MissionEvidence, MissionFeedback } from "./types.ts";

export const LEARNING_ENGINE_CONTRACT = 1 as const;
export type PortableLearningState = Omit<LearningPlanningState, "focusSessions" | "creditedFocus"> &
  Required<Pick<LearningPlanningState, "creditedFocus">>;

export function inspectLearningPlan(state: PortableLearningState, today: string) {
  validateStudyCalendar(state.studyCalendar);
  if (!isCalendarDate(today)) throw new Error("A valid study date is required.");
  const active = state.missions.filter(mission => mission.status === "active");
  const recommendation = recommendNextTarget(state, today);
  const blockedGoals = state.goals.filter(goal => goal.status === "active" &&
    !active.some(mission => mission.goalId === goal.id)).flatMap(goal => {
      const issue = missionGenerationIssue(state, goal.id);
      return issue ? [{ goalId: goal.id, reason: issue }] : [];
    });
  return {
    contractVersion: LEARNING_ENGINE_CONTRACT,
    activeMissionIds: active.map(mission => mission.id).sort(),
    recommendation,
    dueReviews: countDueReviewTargets(state, today),
    blockedGoals,
    nextAction: active.length ? "resume" as const : recommendation ? "study" as const :
      blockedGoals.length ? "resolve" as const : "rest" as const,
  };
}

export type PortableMissionRequest = { goalId: string; dateKey: string; createdAt: string; intent: "recommended" | "extra"; learnerContext?: LearnerContext };

export function planPortableMission(
  state: PortableLearningState,
  request: PortableMissionRequest,
): DailyMission | null {
  validateStudyCalendar(state.studyCalendar);
  if (state.studyCalendar && studyDateKey(request.createdAt, state.studyCalendar) !== request.dateKey) {
    throw new Error("Mission date does not match the configured study calendar.");
  }
  return composeLearningMission(state, request.goalId, { ...request, rewardEligible: false });
}

/** Accept an exact preview against current state. Persist the result atomically in the host. */
export function acceptPortableMission<T extends PortableLearningState>(
  state: T, request: PortableMissionRequest, preview: DailyMission,
): T {
  const existing = state.missions.find(mission => mission.id === preview.id);
  if (existing) {
    // A retry must not replace an accepted or already completed mission.
    if (existing.goalId === preview.goalId && existing.topicId === preview.topicId &&
        existing.date === preview.date && existing.createdAt === preview.createdAt &&
        existing.rewardOpportunityId === preview.rewardOpportunityId && !existing.rewardEligible &&
        request.goalId === preview.goalId && request.dateKey === preview.date &&
        request.createdAt === preview.createdAt) return state;
    throw new Error("Mission ID already belongs to another record.");
  }
  const current = planPortableMission(state, request);
  if (!current || JSON.stringify(current) !== JSON.stringify(preview)) {
    throw new Error("Study context changed. Refresh the mission before accepting.");
  }
  return { ...state, missions: [current, ...state.missions] };
}

/** Host supplies canonical active and historical Focus links, never synthetic sessions. */
export function editPortableChecklist<T extends PortableLearningState>(
  state: T, missionId: string, action: ChecklistAction, protection: ChecklistProtection = {},
): T {
  const mission = state.missions.find(item => item.id === missionId);
  if (!mission || mission.rewardEligible || mission.xpAwarded) return state;
  return editMissionChecklist(state, missionId, action, protection);
}

/** Explicit checklist updates are independent of elapsed Focus time. */
export function setPortableStepCompletion<T extends PortableLearningState>(
  state: T, missionId: string, stepId: string, completed: boolean,
): T {
  const mission = state.missions.find(item => item.id === missionId);
  if (!mission || mission.status !== "active" || mission.rewardEligible || mission.xpAwarded) return state;
  const step = mission.steps.find(item => item.id === stepId);
  if (!step || step.completed === completed) return state;
  return { ...state, missions: state.missions.map(item => item.id === missionId
    ? { ...item, steps: item.steps.map(row => row.id === stepId ? { ...row, completed } : row) }
    : item) };
}

/** Complete work without issuing XP, Focus credit or an automatic mastery gain. */
export function completePortableMission<T extends PortableLearningState>(
  state: T, missionId: string, evidence: MissionEvidence,
): T {
  const mission = state.missions.find(item => item.id === missionId);
  if (!mission || mission.status !== "active" || mission.rewardEligible || mission.xpAwarded) return state;
  if (Date.parse(evidence.submittedAt) < Date.parse(mission.createdAt)) {
    throw new Error("Completion cannot precede mission creation.");
  }
  const result = completeMission(mission, evidence);
  if (result.mission === mission) return state;
  const completedDay = studyDateKey(evidence.submittedAt, state.studyCalendar);
  return { ...state, missions: state.missions.map(item => item.id === missionId ? { ...result.mission, completedDay } : item) };
}

/** User-reported understanding is a separate event, using existing retention safeguards. */
export function recordPortableFeedback<T extends PortableLearningState>(
  state: T, missionId: string, feedback: MissionFeedback,
): T {
  const submittedDay = studyDateKey(feedback.submittedAt, state.studyCalendar);
  if (!isCalendarDate(submittedDay)) return state;
  return applyMissionFeedbackInState(state, missionId, { ...feedback, submittedDay }, state.studyCalendar ?? { mode: "auto" });
}

/** Explicit lifecycle actions. The host supplies current Focus locks and commits
 * mission/Plan changes together. None of these operations credits work. */
export type PortableChangeRequest = {
  dateKey: string;
  createdAt: string;
  learnerContext?: LearnerContext;
};

function validateChangeDate(state: PortableLearningState, mission: DailyMission, request: PortableChangeRequest): void {
  validateStudyCalendar(state.studyCalendar);
  if (!isCalendarDate(request.dateKey) || studyDateKey(request.createdAt, state.studyCalendar) !== request.dateKey ||
      Date.parse(request.createdAt) < Date.parse(mission.createdAt)) {
    throw new Error("Lifecycle event must match the study calendar and follow mission creation.");
  }
}

function activePortableMission(state: PortableLearningState, missionId: string): DailyMission | undefined {
  return state.missions.find(item => item.id === missionId && item.status === "active" && !item.rewardEligible && !item.xpAwarded);
}

/** Defer optional work until another day. Retain partial checklist progress
 * in the historical record; do not move its review date or claim completion.
 * Urgent and required tasks remain eligible even after an explicit deferral. */
export function deferPortableMission<T extends PortableLearningState>(
  state: T, missionId: string, request: PortableChangeRequest, protection: ChecklistProtection = {},
): T {
  const mission = activePortableMission(state, missionId);
  if (!mission || protection.lockedMissionIds?.includes(mission.id)) return state;
  validateChangeDate(state, mission, request);
  return { ...state, missions: state.missions.map(item => item.id === missionId
    ? { ...item, status: "abandoned" as const, carryoverDecision: "skipped" as const, deferredDay: request.dateKey }
    : item) };
}

/** Replace an untouched flexible checklist using the shared composer. Once
 * work has begun, edit unfinished steps instead of silently restarting it.
 * Keep the old record and its ID; a host must remap the Plan card atomically. */
export function adjustPortableMission<T extends PortableLearningState>(
  state: T, missionId: string, adjustment: MissionAdjustment,
  request: PortableChangeRequest, protection: ChecklistProtection = {},
): T {
  const mission = activePortableMission(state, missionId);
  if (!mission || mission.evidencePolicy !== "optional" || mission.learningTargetKey?.startsWith("source:") ||
      protection.lockedMissionIds?.includes(mission.id) ||
      mission.steps.some(step => step.completed || protection.protectedStepIds?.includes(step.id))) return state;
  if (!["less-time", "more-challenge", "different-topic", "review"].includes(adjustment)) return state;
  validateChangeDate(state, mission, request);
  const goal = state.goals.find(item => item.id === mission.goalId && item.status === "active");
  if (!goal || referencePlanningIssue(goal)) return state;
  const topic = goal.learningTopics?.find(item => item.id === mission.topicId);
  if (topic && isConfirmedTaskTopic(goal, topic)) return state;
  if (adjustment === "less-time" && mission.steps.reduce((sum, step) => sum + step.minutes, 0) <= 15) return state;
  if (adjustment === "review" && (!topic || mission.kind === "review")) return state;
  if (adjustment === "more-challenge" && mission.difficulty === "hard") return state;
  return replaceActiveMissionInState(state, missionId, request.dateKey, adjustment, {
    createdAt: request.createdAt, learnerContext: request.learnerContext,
  });
}
