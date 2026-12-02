/**
 * Versioned host-facing boundary. No React, Next.js, browser storage, camera,
 * XP ledger, Focus timer or network dependency.
 * Hosts persist results atomically and own all actual Focus accounting.
 */
import { countDueReviewTargets, recommendNextTarget } from "./adaptive-learning.ts";
import { composeLearningMission, missionGenerationIssue, type LearnerContext } from "./mission-generator.ts";
import { applyMissionFeedbackInState, completeMission } from "./progress.ts";
import { isCalendarDate } from "./study-records.ts";
import type { DailyMission, LearningPlanningState, MissionEvidence, MissionFeedback } from "./types.ts";

export const LEARNING_ENGINE_CONTRACT = 1 as const;
export type PortableLearningState = Omit<LearningPlanningState, "focusSessions" | "creditedFocus"> &
  Required<Pick<LearningPlanningState, "creditedFocus">>;

export function inspectLearningPlan(state: PortableLearningState, today: string) {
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

export function planPortableMission(
  state: PortableLearningState,
  request: { goalId: string; dateKey: string; createdAt: string; intent: "recommended" | "extra"; learnerContext?: LearnerContext },
): DailyMission | null {
  return composeLearningMission(state, request.goalId, { ...request, rewardEligible: false });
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
  const result = completeMission(mission, evidence);
  if (result.mission === mission) return state;
  return { ...state, missions: state.missions.map(item => item.id === missionId ? result.mission : item) };
}

/** User-reported understanding is a separate event, using existing retention safeguards. */
export function recordPortableFeedback<T extends PortableLearningState>(
  state: T, missionId: string, feedback: MissionFeedback,
): T {
  return applyMissionFeedbackInState(state, missionId, feedback);
}
