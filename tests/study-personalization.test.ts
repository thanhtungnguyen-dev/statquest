import assert from "node:assert/strict";
import test from "node:test";
import { analyzeStudyHistory } from "../src/lib/study-personalization.ts";
import type { DailyMission, MissionFeedbackReason } from "../src/lib/types.ts";

function mission(day: string, reason: MissionFeedbackReason | null, confidence: 1 | 2 | 3 | 4 | 5 = 2, overrides: Partial<DailyMission> = {}): DailyMission {
  const timestamp = new Date(day + "T12:00:00").toISOString();
  return {
    id: "mission:" + day, goalId: "math", topicId: "proofs", date: day, status: "completed",
    completedAt: timestamp, evidencePolicy: "optional", learningTargetKey: "topic:proofs",
    feedback: { confidence, difficulty: confidence <= 2 ? "difficult" : "about-right", reasons: reason ? [reason] : [], submittedAt: timestamp },
    ...overrides,
  } as DailyMission;
}

test("repeated mistakes on distinct days inform a generic difficult outcome", () => {
  const history = [mission("2026-08-19", "mistakes"), mission("2026-08-22", "mistakes"), mission("2026-08-24", null)];
  const result = analyzeStudyHistory(history, "math", "proofs", "2026-08-25");
  assert.equal(result.recurringObstacle, "mistakes");
  assert.equal(result.matchingDays, 2);
  assert.equal(result.sampledDays, 3);
  assert.deepEqual(analyzeStudyHistory([...history].reverse(), "math", "proofs", "2026-08-25"), result);
});

test("one day cannot manufacture a recurring obstacle and history is topic-scoped", () => {
  const history = [
    mission("2026-08-22", "mistakes"),
    mission("2026-08-22", "mistakes", 2, { id: "duplicate" }),
    mission("2026-08-21", "mistakes", 2, { goalId: "other" }),
    mission("2026-08-20", "mistakes", 2, { topicId: "sets" }),
    mission("2026-08-19", "mistakes", 2, { learningTargetKey: "source:assignment" }),
    mission("2026-08-18", "mistakes", 2, { status: "abandoned" }),
    mission("2026-07-01", "mistakes"),
    mission("2026-08-26", "mistakes"),
  ];
  const result = analyzeStudyHistory(history, "math", "proofs", "2026-08-25");
  assert.equal(result.recurringObstacle, null);
  assert.equal(result.sampledDays, 1);
});
test("recent success or a different specific obstacle stops stale personalization", () => {
  const prior = [mission("2026-08-19", "mistakes"), mission("2026-08-22", "mistakes")];
  assert.equal(analyzeStudyHistory([...prior, mission("2026-08-24", "independent", 5)], "math", "proofs", "2026-08-25").recurringObstacle, null);
  assert.equal(analyzeStudyHistory([...prior, mission("2026-08-24", "needed-hints")], "math", "proofs", "2026-08-25").recurringObstacle, null);
});
test("invalid dates and delayed future feedback are not used", () => {
  const bad = mission("2026-08-22", "mistakes");
  const result = analyzeStudyHistory([
    { ...bad, completedAt: "invalid" },
    { ...bad, feedback: { ...bad.feedback!, submittedAt: "2026-09-01T12:00:00Z" } },
  ], "math", "proofs", "2026-08-25");
  assert.equal(result.latestFeedback, null);
  assert.equal(analyzeStudyHistory([bad], "math", "proofs", "2026-02-30").sampledDays, 0);
});
