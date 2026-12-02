import assert from "node:assert/strict";
import test from "node:test";
import { inspectLearningPlan, planPortableMission, acceptPortableMission, editPortableChecklist, setPortableStepCompletion, completePortableMission, recordPortableFeedback, type PortableLearningState } from "../src/lib/portable-learning.ts";
import { normalizeCreditedStudyFocus } from "../src/lib/credited-study-focus.ts";
import { quickMissionFeedback } from "../src/lib/learning-map.ts";
import type { LearningGoal, CreditedStudyFocus } from "../src/lib/types.ts";

const today = "2026-08-24";
const now = new Date(today + "T12:00:00").toISOString();
const goal: LearningGoal = {
  id: "math", category: "learning", subject: "Discrete Mathematics", currentLevel: "beginner",
  desiredOutcome: "Understand proofs", minutesPerDay: 60, daysPerWeek: 4, deadline: "",
  referenceFiles: [], courseDetails: [], status: "active", position: 0, createdAt: now, completedAt: null,
  learningTopics: [{ id: "proofs", title: "Proof structure", status: "unseen", mastery: 0,
    lastStudiedAt: null, nextReviewDate: null, attemptCount: 0, successCount: 0, sourceReferences: [] }],
};
const state: PortableLearningState = {
  goals: [goal], missions: [], mood: "moderate", moodDate: today, weeklyReviews: [], creditedFocus: [],
};
const request = { goalId: goal.id, dateKey: today, createdAt: now, intent: "recommended" as const };
const credit = (id: string, creditedSeconds: number): CreditedStudyFocus => ({ id, goalId: goal.id, localDate: today, creditedSeconds });

test("host can plan and complete a mission without a timer, profile, XP or persistence", () => {
  const original = JSON.stringify(state);
  assert.equal(inspectLearningPlan(state, today).nextAction, "study");
  const mission = planPortableMission(state, request)!;
  assert.deepEqual(planPortableMission(structuredClone(state), request), mission);
  assert.equal(mission.createdAt, now);
  assert.equal(mission.xp, 0);
  assert.equal(mission.rewardEligible, false);
  assert.equal(mission.topicId, inspectLearningPlan(state, today).recommendation?.topicId);
  let working = acceptPortableMission(state, request, mission);
  assert.equal(acceptPortableMission(working, request, mission), working);
  assert.equal(inspectLearningPlan(working, today).nextAction, "resume");
  assert.throws(() => completePortableMission(working, mission.id, { reflection: "", evidenceUrl: "", submittedAt: now }), /Complete every/);
  for (const step of mission.steps) working = setPortableStepCompletion(working, mission.id, step.id, true);
  const completed = completePortableMission(working, mission.id, { reflection: "", evidenceUrl: "", submittedAt: now });
  assert.equal(completed.missions[0].status, "completed");
  assert.equal(completed.goals[0].learningTopics[0].mastery, 0);
  assert.equal(completed.creditedFocus, state.creditedFocus);
  assert.equal(completePortableMission(completed, mission.id, { reflection: "", evidenceUrl: "", submittedAt: now }), completed);
  assert.equal(inspectLearningPlan(completed, today).nextAction, "rest");
  assert.equal(planPortableMission(completed, request), null);
  assert.ok(planPortableMission(completed, { ...request, intent: "extra" }));
  const feedback = quickMissionFeedback("success", now);
  const improved = recordPortableFeedback(completed, mission.id, feedback);
  assert.equal(improved.goals[0].learningTopics[0].mastery, 9);
  assert.equal(recordPortableFeedback(improved, mission.id, feedback), improved);
  assert.equal(JSON.stringify(state), original);
});

test("host ledger is authoritative and counts unique actual credits", () => {
  const a = credit("a", 1490), b = credit("b", 10);
  const input = { ...state, creditedFocus: [a, a, b, credit("bad", -1)] };
  const recommendation = inspectLearningPlan(input, today).recommendation;
  assert.equal(recommendation?.estimatedMinutes, 35);
  assert.equal(planPortableMission(input, request)?.steps.reduce((n, step) => n + step.minutes, 0), 35);
  assert.equal(inspectLearningPlan({ ...state, creditedFocus: [credit("enough", 3600)] }, today).nextAction, "rest");
  assert.equal(inspectLearningPlan({ ...state, creditedFocus: [credit("enough", 3600), credit("enough", 1800)] }, today).recommendation?.estimatedMinutes, 60);
  assert.deepEqual(normalizeCreditedStudyFocus([a, b, a]), normalizeCreditedStudyFocus([b, a, a]));
});

test("due review remains available with a spent budget and no duplicate XP or timer", () => {
  const due = { ...goal, learningTopics: [{ ...goal.learningTopics[0], status: "comfortable" as const, mastery: 70, attemptCount: 1, nextReviewDate: today }] };
  const input = { ...state, goals: [due], creditedFocus: [credit("full", 3600)] };
  assert.equal(inspectLearningPlan(input, today).recommendation?.kind, "review");
  assert.equal(planPortableMission(input, request)?.kind, "review");
});

test("invalid date and missing sources cannot be silently treated as normal work", () => {
  assert.throws(() => inspectLearningPlan(state, "2026-02-30"), /valid study date/);
  assert.throws(() => planPortableMission(state, { ...request, createdAt: "invalid" }), /valid study date/);
  const blocked = { ...state, goals: [{ ...goal, referenceFiles: [{
    id: "source", name: "lecture.pdf", kind: "pdf" as const, mimeType: "application/pdf", size: 100,
    status: "extracting" as const, progress: 0, extractedText: "", extractionError: null, addedAt: now,
  }] }] };
  assert.equal(inspectLearningPlan(blocked, today).nextAction, "resolve");
  assert.throws(() => planPortableMission(blocked, request), /still being read/);
});


test("acceptance rejects stale or modified previews instead of overwriting current work", () => {
  const preview = planPortableMission(state, request)!;
  assert.throws(() => acceptPortableMission(state, request, { ...preview, title: "Untrusted title" }), /context changed/);
  const changed = { ...state, creditedFocus: [credit("new", 1500)] };
  assert.throws(() => acceptPortableMission(changed, request, preview), /context changed/);
  const accepted = acceptPortableMission(state, request, preview);
  const completedStep = setPortableStepCompletion(accepted, preview.id, preview.steps[0].id, true);
  assert.equal(acceptPortableMission(completedStep, request, preview), completedStep);
  assert.equal(completedStep.missions.length, 1);
});

test("portable checklist edits preserve host Focus links and reward-free mission identity", () => {
  const preview = planPortableMission(state, request)!;
  const accepted = acceptPortableMission(state, request, preview);
  const first = preview.steps[0];
  const action = { type: "edit" as const, id: first.id, title: "Review definitions", instruction: "", minutes: 15 };
  assert.equal(editPortableChecklist(accepted, preview.id, action, { lockedMissionIds: [preview.id] }), accepted);
  assert.equal(editPortableChecklist(accepted, preview.id, action, { protectedStepIds: [first.id] }), accepted);
  const edited = editPortableChecklist(accepted, preview.id, action);
  assert.equal(edited.missions[0].steps[0].title, action.title);
  assert.equal(edited.missions[0].rewardOpportunityId, preview.rewardOpportunityId);
  assert.equal(edited.missions[0].xp, 0);
  assert.equal(edited.creditedFocus, state.creditedFocus);
});

test("portable completion timestamps cannot precede mission creation", () => {
  const preview = planPortableMission(state, request)!;
  let accepted = acceptPortableMission(state, request, preview);
  for (const step of preview.steps) accepted = setPortableStepCompletion(accepted, preview.id, step.id, true);
  assert.throws(() => completePortableMission(accepted, preview.id, {
    reflection: "", evidenceUrl: "", submittedAt: new Date(Date.parse(now) - 1).toISOString(),
  }), /precede mission creation/);
});
