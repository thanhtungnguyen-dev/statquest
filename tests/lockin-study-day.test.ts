import assert from "node:assert/strict";
import test from "node:test";
import { inspectLockInStudyDay, type LockInLearningSnapshot, type LockInLearningBase, type LockInPlanItem } from "../src/lib/lockin-context.ts";
import { planPortableMission, acceptPortableMission, deferPortableMission, completePortableMission, setPortableStepCompletion, adjustPortableMission } from "../src/lib/portable-learning.ts";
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

test("confirmed urgent work is visible ahead of routine reviews and board tasks, even after budget", () => {
  const urgent: LearningGoal = { ...goal, id: "urgent", subject: "Exam preparation", deadline: today };
  const overdue: LearningGoal = { ...goal, id: "review", position: 0, learningTopics: [{
    ...goal.learningTopics[0], status: "comfortable", mastery: 80, attemptCount: 1, nextReviewDate: "2026-10-01",
  }] };
  const snapshot: LockInLearningSnapshot = { ...host, plan: { items: [item("top", "ready", "top")] },
    cards: [{ id: "memory", column: "r3", dueAt: today }],
    focus: { ...host.focus, daily: { [today]: 3600 } } };
  const result = inspectLockInStudyDay(snapshot, { ...learning, goals: [overdue, urgent] }, [], today);
  assert.equal(result.action.kind, "study");
  assert.equal(result.plan.recommendation?.goalId, urgent.id);
  assert.equal(result.plan.recommendation?.priority, "urgent");
  const preview = planPortableMission(result.state, { goalId: urgent.id, dateKey: today, createdAt: now, intent: "recommended" });
  assert.equal(preview?.topicId, result.plan.recommendation?.topicId);
  const onBreak: LockInLearningSnapshot = { ...snapshot, focus: { ...snapshot.focus, sessions: [
    { id: "break", phase: "break", status: "active", creditedSec: 0 },
  ] } };
  const paused = inspectLockInStudyDay(onBreak, { ...learning, goals: [overdue, urgent] }, [], today);
  assert.deepEqual(paused.action, { kind: "resume-focus", sessionId: "break" });
  assert.equal(paused.plan.recommendation?.goalId, urgent.id);
});
test("confirmed overdue task dates are recognized without inventing deadlines from titles", () => {
  const sourceReference = { fileId: "syllabus", fileName: "syllabus.txt", excerpt: "Complete Assignment 2" };
  const task: LearningGoal = { ...goal, id: "task", courseContextReviewed: true,
    courseDetails: [{ id: "course-detail:syllabus:1:task", kind: "task", title: "Assignment 2",
      date: "2026-11-30", confirmed: true, sourceReference }],
    learningTopics: [{ ...goal.learningTopics[0], title: "Assignment 2", sourceReferences: [sourceReference] }],
  };
  const snapshot = { ...host, focus: { ...host.focus, daily: { [today]: 3600 } }, cards: [{ id: "memory", column: "today" as const, isReview: true }] };
  const result = inspectLockInStudyDay(snapshot, { ...learning, goals: [task] }, [], today);
  assert.equal(result.plan.recommendation?.priority, "urgent");
  assert.match(result.plan.recommendation?.reasons.join(" ") ?? "", /overdue/);
  assert.equal(result.action.kind, "study");
  const ordinary = { ...goal, learningTopics: [{ ...goal.learningTopics[0], title: "Exam tomorrow" }] };
  const other = inspectLockInStudyDay(snapshot, { ...learning, goals: [ordinary] }, [], today);
  assert.equal(other.plan.recommendation, null);
  assert.equal(other.action.kind, "review-memory");
});

test("a deferred or completed mission cannot be silently revived through an old Plan card", () => {
  const initial = inspectLockInStudyDay(host, learning, [], today).state;
  const request = { goalId: "g", dateKey: today, createdAt: now, intent: "recommended" as const };
  const mission = planPortableMission(initial, request)!;
  const accepted = acceptPortableMission(initial, request, mission);
  const snapshot = { ...host, plan: { items: [item("stale", "in_progress", "top")] } };
  const links = [{ planItemId: "stale", goalId: "g", missionId: mission.id }];
  const deferred = deferPortableMission(accepted, mission.id, request);
  const before = JSON.stringify({ snapshot, deferred });
  const result = inspectLockInStudyDay(snapshot, deferred, links, today);
  assert.equal(result.action.kind, "resolve");
  assert.deepEqual(result.planLinkIssues, [{ planItemId: "stale", missionId: mission.id, kind: "inactive-mission" }]);
  assert.equal(result.openPlanItems.length, 1);
  assert.equal(JSON.stringify({ snapshot, deferred }), before);
  let checked = accepted;
  for (const step of mission.steps) checked = setPortableStepCompletion(checked, mission.id, step.id, true);
  const completed = completePortableMission(checked, mission.id, { reflection: "", evidenceUrl: "", submittedAt: now });
  assert.equal(inspectLockInStudyDay(snapshot, completed, links, today).action.kind, "resolve");
  const replaced = adjustPortableMission(accepted, mission.id, "less-time", request);
  assert.equal(inspectLockInStudyDay(snapshot, replaced, links, today).action.kind, "resume-mission");
});
test("a Done card does not complete an active mission; duplicate and invalid links need explicit resolution", () => {
  const initial = inspectLockInStudyDay(host, learning, [], today).state;
  const request = { goalId: "g", dateKey: today, createdAt: now, intent: "recommended" as const };
  const mission = planPortableMission(initial, request)!;
  const accepted = acceptPortableMission(initial, request, mission);
  const link = { planItemId: "a", goalId: "g", missionId: mission.id };
  const done = inspectLockInStudyDay({ ...host, plan: { items: [item("a", "done")] } }, accepted, [link], today);
  assert.equal(done.action.kind, "resume-mission");
  assert.equal(done.planLinkIssues[0].kind, "card-done-before-mission");
  assert.equal(done.state.goals[0].learningTopics[0].mastery, 0);
  const duplicate = inspectLockInStudyDay({ ...host, plan: { items: [item("b", "ready"), item("a", "ready")] } },
    accepted, [link, { ...link, planItemId: "b" }], today);
  assert.equal(duplicate.action.kind, "resume-mission");
  assert.deepEqual(duplicate.planLinkIssues.map(issue => issue.kind), ["duplicate-mission-link", "duplicate-mission-link"]);
  const invalid = inspectLockInStudyDay({ ...host, plan: { items: [item("a", "in_progress")] } },
    learning, [{ ...link, missionId: "missing" }], today);
  assert.equal(invalid.planLinkIssues[0].kind, "invalid-link");
  assert.notEqual(invalid.action.kind, "resume-plan");
});
test("an invalid competing goal link cannot attribute historical Focus to a guessed owner", () => {
  const snapshot: LockInLearningSnapshot = { ...host, plan: { items: [item("a", "ready")] },
    focus: { ...host.focus, daily: { [today]: 600 }, sessions: [
      { id: "s", taskId: "a", phase: "focus", status: "done", creditedSec: 600, completedFocusDay: today },
    ] } };
  const result = inspectLockInStudyDay(snapshot, learning, [
    { planItemId: "a", goalId: "g" }, { planItemId: "a", goalId: "missing" },
  ], today);
  assert.equal(result.state.creditedFocus.length, 0);
  assert.equal(result.diagnostics.unattributedSecondsToday, 600);
  assert.equal(result.planLinkIssues[0].kind, "invalid-link");
});
