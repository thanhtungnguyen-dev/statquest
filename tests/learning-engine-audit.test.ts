import assert from "node:assert/strict";
import test from "node:test";
import { performance } from "node:perf_hooks";
import { planPortableMission, inspectLearningPlan, type PortableLearningState } from "../src/lib/portable-learning.ts";
import type { DailyMission, LearningGoal, LearningTopic } from "../src/lib/types.ts";

const day = "2026-12-01";
const now = "2026-12-01T12:00:00.000Z";
const topic = (id: string, title: string, extra: Partial<LearningTopic> = {}): LearningTopic => ({
  id, title, status: "unseen", mastery: 0, lastStudiedAt: null, nextReviewDate: null,
  attemptCount: 0, successCount: 0, sourceReferences: [], ...extra,
});
function goal(id: string, subject: string, topics: LearningTopic[], extra: Partial<LearningGoal> = {}): LearningGoal {
  return { id, category: "learning", subject, currentLevel: "intermediate", desiredOutcome: "Understand and apply the current material",
    minutesPerDay: 60, daysPerWeek: 4, deadline: "", referenceFiles: [], courseDetails: [],
    learningTopics: topics, status: "active", position: 0, createdAt: "2026-08-01T12:00:00.000Z", completedAt: null, ...extra };
}
function state(goals: LearningGoal[], missions: DailyMission[] = []): PortableLearningState {
  return { goals, missions, creditedFocus: [], weeklyReviews: [], mood: "moderate", moodDate: day, studyCalendar: { mode: "offset", minutes: 0 } };
}
function request(goalId: string) {
  return { goalId, dateKey: day, createdAt: now, intent: "recommended" as const };
}
test("synthetic coursework scenarios produce focused, relevant and editable missions", t => {
  const scenarios = [
    ["CPSC 351", "Preview Lecture 17", "Prepare questions"],
    ["MATH 271", "Tutorial 12", "Attempt the tutorial questions"],
    ["CPSC 355", "Assignment 2", "Check against requirements"],
    ["CPSC 329", "Final exam", "Practice without notes"],
    ["Software Engineering", "Build a project", "Test your work"],
    ["English", "English vocabulary", "Test yourself"],
  ];
  for (const [subject, label, expected] of scenarios) {
    const g = goal(subject, subject, [topic("selected", label)]);
    const mission = planPortableMission(state([g]), request(g.id))!;
    assert.equal(mission.topicId, "selected");
    assert.equal(mission.evidencePolicy, "optional");
    assert.equal(mission.xp, 0);
    assert.equal(mission.steps.length, 4);
    assert.ok(mission.steps.some(step => step.title === expected));
    assert.ok(mission.steps.every(step => step.title.trim() && step.instruction.trim()));
    assert.equal(mission.steps.reduce((sum, step) => sum + step.minutes, 0), 60);
    assert.doesNotMatch(JSON.stringify(mission.steps), /due tomorrow|exam in \d+ days|question [0-9]+/i);
    t.diagnostic(JSON.stringify({ subject, title: mission.title, checklist: mission.steps.map(step => ({ title: step.title, instruction: step.instruction })) }));
  }
});

test("portable planner scale benchmark: 12 goals, 240 topics, 10000 past missions", t => {
  const goals = Array.from({ length: 12 }, (_, g) => goal("goal-" + g, "Course " + g,
    Array.from({ length: 20 }, (_, n) => topic("topic-" + n, "Concept " + n)), { position: g }));
  const seed = planPortableMission(state([goals[0]]), request(goals[0].id))!;
  const missions: DailyMission[] = Array.from({ length: 10000 }, (_, index) => ({
    ...seed, id: "history-" + index, goalId: goals[index % goals.length].id,
    topicId: "topic-" + (index % 20), date: "2026-09-01", completedDay: "2026-09-01",
    completedAt: "2026-09-01T12:00:00.000Z", status: "completed",
  }));
  const input = state(goals, missions);
  const baseline = inspectLearningPlan(input, day);
  assert.ok(baseline.recommendation);
  const times: number[] = [];
  for (let i = 0; i < 15; i++) {
    const start = performance.now();
    const plan = inspectLearningPlan(input, day);
    const preview = planPortableMission(input, request(plan.recommendation!.goalId));
    times.push(performance.now() - start);
    assert.deepEqual(plan, baseline);
    assert.equal(preview?.topicId, baseline.recommendation.topicId);
  }
  times.sort((a,b) => a-b);
  const median = times[Math.floor(times.length / 2)];
  const p95 = times[Math.ceil(times.length * 0.95) - 1];
  t.diagnostic(JSON.stringify({ benchmark: "portable-inspect-plus-preview", goals: 12, topics: 240, missions: 10000,
    samples: times.length, medianMs: Number(median.toFixed(2)), p95Ms: Number(p95.toFixed(2)), node: process.version }));
  // Broad regression ceiling, not a measured Windows responsiveness guarantee.
  assert.ok(p95 < 2000, "Planning exceeded the 2-second synthetic regression ceiling");
});
