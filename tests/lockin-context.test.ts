import assert from "node:assert/strict";
import test from "node:test";
import { readLockInLearningContext, lockInPlanDraft, type LockInLearningSnapshot, type LockInLearningBase } from "../src/lib/lockin-context.ts";
import { inspectLearningPlan, planPortableMission } from "../src/lib/portable-learning.ts";
import type { LearningGoal } from "../src/lib/types.ts";

const today = "2026-12-01";
const now = new Date(today + "T12:00:00").toISOString();
const goal: LearningGoal = {
  id: "math", category: "learning", subject: "MATH 271", currentLevel: "intermediate",
  desiredOutcome: "Understand proofs", minutesPerDay: 60, daysPerWeek: 4, deadline: "",
  referenceFiles: [], courseDetails: [], status: "active", position: 0, createdAt: now, completedAt: null,
  learningTopics: [{ id: "proofs", title: "Proof structure", status: "unseen", mastery: 0,
    lastStudiedAt: null, nextReviewDate: null, attemptCount: 0, successCount: 0, sourceReferences: [] }],
};
const learning: LockInLearningBase = { goals: [goal], missions: [], mood: "moderate", moodDate: today, weeklyReviews: [] };
const task = { id: "plan-1", number: 1, title: "Proof practice", status: "in_progress" as const,
  priority: "top" as const, estimate: 2, focusedSec: 9999, createdAt: today };
const session = { id: "session-1", phase: "break" as const, status: "active" as const,
  taskId: task.id, creditedSec: 1500, completedFocusDay: today };
const host: LockInLearningSnapshot = {
  plan: { items: [task] },
  focus: { sessions: [session], daily: { [today]: 2400 }, goalMinutes: 60 },
  cards: [], settings: { dailyReviewCap: 10, tz: { mode: "auto" } },
  stats: { reviewLog: {} },
};
const links = [{ planItemId: task.id, goalId: goal.id }];
const request = { goalId: goal.id, dateKey: today, createdAt: now, intent: "recommended" as const };

test("LockIn break phase retains original focus credit; partial stops and aggregate totals never double count", () => {
  const input = { ...host, focus: { ...host.focus, sessions: [session, session, {
    ...session, id: "partial", phase: "focus" as const, status: "cancelled" as const, creditedSec: 900, completedFocusDay: undefined,
  }] } };
  const before = JSON.stringify(input);
  const result = readLockInLearningContext(input, learning, links, today);
  assert.deepEqual(result.state.creditedFocus, [{ id: "lockin:focus:session-1", goalId: "math", localDate: today, creditedSeconds: 1500 }]);
  assert.equal(result.diagnostics.undatedCreditedSessions, 1);
  assert.equal(result.diagnostics.unattributedSecondsToday, 900);
  assert.equal(inspectLearningPlan(result.state, today).recommendation?.estimatedMinutes, 20);
  assert.equal(planPortableMission(result.state, request)?.steps.reduce((sum, step) => sum + step.minutes, 0), 20);
  assert.equal(JSON.stringify(input), before);
});

test("pruned and unlinked Focus history still satisfies the global budget without creating mastery", () => {
  const result = readLockInLearningContext({ ...host, focus: { ...host.focus, sessions: [], daily: { [today]: 3600 } } }, learning, [], today);
  assert.equal(result.state.creditedFocus.length, 0);
  assert.equal(result.diagnostics.unattributedSecondsToday, 3600);
  assert.equal(inspectLearningPlan(result.state, today).nextAction, "rest");
  assert.equal(planPortableMission(result.state, request), null);
  assert.ok(planPortableMission(result.state, { ...request, intent: "extra" }));
  assert.equal(result.state.goals[0].learningTopics[0].mastery, 0);
  const due = { ...learning, goals: [{ ...goal, learningTopics: [{ ...goal.learningTopics[0],
    status: "comfortable" as const, mastery: 70, nextReviewDate: today, attemptCount: 1 }] }] };
  const dueResult = readLockInLearningContext({ ...host, focus: { ...host.focus, daily: { [today]: 3600 } } }, due, links, today);
  assert.equal(inspectLearningPlan(dueResult.state, today).recommendation?.kind, "review");
});

test("conflicting copies and inconsistent daily totals do not attribute guessed seconds", () => {
  const input = { ...host, focus: { ...host.focus, sessions: [session, { ...session, creditedSec: 1600 }] } };
  const duplicate = readLockInLearningContext(input, learning, links, today);
  assert.deepEqual(duplicate.diagnostics.conflictingSessionIds, ["session-1"]);
  assert.equal(duplicate.state.creditedFocus.length, 0);
  const inconsistent = readLockInLearningContext({ ...host, focus: { ...host.focus, daily: { [today]: 1000 } } }, learning, links, today);
  assert.deepEqual(inconsistent.diagnostics.inconsistentDays, [today]);
  assert.equal(inconsistent.state.creditedFocus.length, 0);
  const unmapped = readLockInLearningContext(host, learning, [], today);
  assert.equal(unmapped.state.creditedFocus.length, 0);
  assert.equal(unmapped.openPlanItems[0].goalId, null);
});

test("existing Plan tasks and Memory review cap are separate from learning mission state", () => {
  const input: LockInLearningSnapshot = {
    ...host,
    plan: { items: [{ ...task, status: "done", doneAt: today }, { ...task, id: "manual", number: 2, checklist: [{ id: "a", text: "Read", done: false }] }] },
    cards: [{ id: "a", column: "today", isReview: true }, ...Array.from({ length: 10 }, (_, i) => ({
      id: "due-" + i, column: "r3" as const, dueAt: today,
    }))],
    stats: { reviewLog: { [today]: { remember: 3, forget: 1, easy: 1 } } },
    settings: { ...host.settings, tz: { mode: "offset", minutes: 420 } },
  };
  const result = readLockInLearningContext(input, learning, links, today);
  assert.deepEqual(result.memory, { reviewCardsInToday: 1, dueInReviewColumns: 10, reviewedToday: 5, returnable: 4, deferred: 6 });
  assert.equal(result.openPlanItems.length, 1);
  assert.equal(result.openPlanItems[0].id, "manual");
  assert.equal(result.state.missions.length, 0);
  assert.equal(result.diagnostics.calendarMode, "offset");
  assert.deepEqual(result.state.studyCalendar, { mode: "offset", minutes: 420 });
  const mission = planPortableMission(result.state, { ...request, createdAt: "2026-12-01T10:00:00.000Z" })!;
  const draft = lockInPlanDraft(mission, today);
  assert.equal(draft.status, "ready");
  assert.deepEqual(draft.checklist.map(step => step.id), mission.steps.map(step => step.id));
  assert.equal(draft.estimate, mission.steps.reduce((sum, step) => sum + step.minutes, 0) / 60);
  assert.equal("number" in draft, false);
});
