import assert from "node:assert/strict";
import test from "node:test";
import { inspectLockInStudyDay, type LockInLearningSnapshot, type LockInLearningBase, type LockInPlanItem } from "../src/lib/lockin-context.ts";
import { planPortableMission, acceptPortableMission } from "../src/lib/portable-learning.ts";
import type { LearningGoal } from "../src/lib/types.ts";
const today = "2026-12-01";
const now = "2026-12-01T12:00:00.000Z";
const goal: LearningGoal = { id: "g", category: "learning", subject: "Math", currentLevel: "intermediate",
  desiredOutcome: "Understand proofs", minutesPerDay: 60, daysPerWeek: 4, deadline: "", referenceFiles: [], courseDetails: [],
  learningTopics: [{ id: "t", title: "Proofs", status: "unseen", mastery: 0, lastStudiedAt: null,
    nextReviewDate: null, attemptCount: 0, successCount: 0, sourceReferences: [] }],
  status: "active", position: 0, createdAt: now, completedAt: null };
const learning: LockInLearningBase = { goals: [goal], missions: [], weeklyReviews: [], mood: "moderate", moodDate: today };
const host: LockInLearningSnapshot = { plan: { items: [] }, focus: { sessions: [], daily: {}, goalMinutes: 60 },
  cards: [], settings: { dailyReviewCap: 10, tz: { mode: "offset", minutes: 0 } }, stats: { reviewLog: {} } };
const item = (id: string, status: LockInPlanItem["status"], priority?: LockInPlanItem["priority"]): LockInPlanItem =>
  ({ id, number: 1, title: id, status, priority, createdAt: today });
test("resume active focus and linked mission instead of creating another task", () => {
  const ctx = inspectLockInStudyDay(host, learning, [], today);
  const request = { goalId: "g", dateKey: today, createdAt: now, intent: "recommended" as const };
  const mission = planPortableMission(ctx.state, request)!;
  const accepted = acceptPortableMission(ctx.state, request, mission);
  const card = item("existing", "ready");
  const withPlan = { ...host, plan: { items: [card] } };
  const links = [{ planItemId: card.id, goalId: "g", missionId: mission.id }];
  assert.deepEqual(inspectLockInStudyDay(withPlan, accepted, links, today).action, { kind: "resume-plan", planItemId: "existing" });
  const withTimer: LockInLearningSnapshot = { ...withPlan, focus: { ...host.focus, sessions: [
    { id: "timer", phase: "focus", status: "paused", creditedSec: 0, taskId: card.id },
  ] } };
  assert.deepEqual(inspectLockInStudyDay(withTimer, accepted, links, today).action, { kind: "resume-focus", sessionId: "timer" });
});
test("top and ongoing tasks stay visible after daily target; ordinary tasks do not force extra study", () => {
  const spent = { ...host, focus: { ...host.focus, daily: { [today]: 3600 } } };
  const before = JSON.stringify(spent);
  assert.equal(inspectLockInStudyDay(spent, learning, [], today).action.kind, "rest");
  assert.equal(inspectLockInStudyDay({ ...spent, plan: { items: [item("normal", "ready")] } }, learning, [], today).action.kind, "rest");
  assert.deepEqual(inspectLockInStudyDay({ ...spent, plan: { items: [item("top", "ready", "top")] } }, learning, [], today).action, { kind: "open-plan", planItemId: "top" });
  assert.deepEqual(inspectLockInStudyDay({ ...spent, plan: { items: [item("ongoing", "in_progress")] } }, learning, [], today).action, { kind: "resume-plan", planItemId: "ongoing" });
  assert.equal(JSON.stringify(spent), before);
});
test("Memory workload is separate and backlog alone does not prevent rest", () => {
  const spent = { ...host, focus: { ...host.focus, daily: { [today]: 3600 } }, plan: { items: [item("later", "backlog", "top")] } };
  assert.equal(inspectLockInStudyDay(spent, learning, [], today).action.kind, "rest");
  const memory: LockInLearningSnapshot = { ...spent, cards: [{ id: "card", column: "r3", dueAt: today }] };
  assert.deepEqual(inspectLockInStudyDay(memory, learning, [], today).action, { kind: "review-memory", count: 1 });
  const due = { ...learning, goals: [{ ...goal, learningTopics: [{ ...goal.learningTopics[0], status: "comfortable" as const, mastery: 70, attemptCount: 1, nextReviewDate: today }] }] };
  assert.equal(inspectLockInStudyDay(memory, due, [], today).action.kind, "study");
});
