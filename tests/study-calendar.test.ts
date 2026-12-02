import assert from "node:assert/strict";
import test from "node:test";
import { studyDateKey, addStudyDays } from "../src/lib/study-calendar.ts";
import { inspectLearningPlan, planPortableMission, acceptPortableMission, setPortableStepCompletion, completePortableMission, recordPortableFeedback, type PortableLearningState } from "../src/lib/portable-learning.ts";
import { quickMissionFeedback } from "../src/lib/learning-map.ts";
import { analyzeStudyHistory } from "../src/lib/study-personalization.ts";
import type { LearningGoal } from "../src/lib/types.ts";

const calendar = { mode: "offset" as const, minutes: 420 };
const timestamp = "2026-12-01T18:00:00.000Z";
const day = "2026-12-02";
const goal: LearningGoal = {
  id: "math", category: "learning", subject: "Mathematics", currentLevel: "intermediate",
  desiredOutcome: "Understand proofs", minutesPerDay: 60, daysPerWeek: 4, deadline: "",
  referenceFiles: [], courseDetails: [], status: "active", position: 0, createdAt: timestamp, completedAt: null,
  learningTopics: [{ id: "proofs", title: "Proof structure", status: "unseen", mastery: 0,
    lastStudiedAt: null, nextReviewDate: null, attemptCount: 0, successCount: 0, sourceReferences: [] }],
};
const initial: PortableLearningState = { goals: [goal], missions: [], mood: "moderate", moodDate: day, weeklyReviews: [], creditedFocus: [], studyCalendar: calendar };

test("fixed offsets match host dates at midnight, leap day and year boundaries", () => {
  assert.equal(studyDateKey(timestamp, calendar), day);
  assert.equal(studyDateKey(timestamp, { mode: "offset", minutes: -300 }), "2026-12-01");
  assert.equal(studyDateKey("2026-12-31T10:00:00Z", { mode: "offset", minutes: 840 }), "2027-01-01");
  assert.equal(studyDateKey("2026-12-01T18:15:00Z", { mode: "offset", minutes: 345 }), day);
  assert.equal(addStudyDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addStudyDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addStudyDays("2026-03-08", 1), "2026-03-09");
  assert.throws(() => studyDateKey(timestamp, { mode: "offset", minutes: 999 }), /Invalid study calendar offset/);
});

test("portable completion and feedback share the configured calendar and preserve recorded day", () => {
  const request = { goalId: goal.id, dateKey: day, createdAt: timestamp, intent: "recommended" as const };
  assert.throws(() => planPortableMission(initial, { ...request, dateKey: "2026-12-01" }), /configured study calendar/);
  const preview = planPortableMission(initial, request)!;
  let working = acceptPortableMission(initial, request, preview);
  for (const step of preview.steps) working = setPortableStepCompletion(working, preview.id, step.id, true);
  working = completePortableMission(working, preview.id, { reflection: "", evidenceUrl: "", submittedAt: timestamp });
  assert.equal(working.missions[0].completedDay, day);
  working = recordPortableFeedback(working, preview.id, quickMissionFeedback("success", timestamp));
  assert.equal(working.missions[0].feedback?.submittedDay, day);
  assert.equal(working.goals[0].learningTopics[0].lastStudiedDay, day);
  assert.equal(working.goals[0].learningTopics[0].nextReviewDate, "2026-12-05");
  assert.equal(inspectLearningPlan(working, day).nextAction, "rest");
  const moved = { ...working, studyCalendar: { mode: "offset" as const, minutes: -300 } };
  assert.equal(inspectLearningPlan(moved, day).nextAction, "rest");
  assert.equal(analyzeStudyHistory(moved.missions, goal.id, "proofs", day, moved.studyCalendar).sampledDays, 1);
  assert.equal(recordPortableFeedback(moved, preview.id, quickMissionFeedback("success", timestamp)), moved);
});
