import assert from "node:assert/strict";
import test from "node:test";
import { editMissionChecklist, checklistEditingIssue } from "../src/lib/mission-checklist.ts";
import { generateDailyMission } from "../src/lib/mission-generator.ts";
import { EMPTY_STATE } from "../src/lib/storage.ts";
import type { LearningGoal, StatQuestState } from "../src/lib/types.ts";

const goal: LearningGoal = {
  id: "g", category: "learning", subject: "Discrete Mathematics", currentLevel: "intermediate",
  desiredOutcome: "Understand proofs", minutesPerDay: 60, daysPerWeek: 4, deadline: "",
  referenceFiles: [], courseDetails: [], learningTopics: [], status: "active", position: 0,
  createdAt: "2026-08-19T00:00:00.000Z", completedAt: null,
};
const mission = generateDailyMission(goal, "standard", "2026-08-24");
const initial: StatQuestState = { ...EMPTY_STATE, goals: [goal], missions: [mission] };
const first = mission.steps[0];
const second = mission.steps[1];

test("custom checklist retains mission identity and reward opportunity", () => {
  const edited = editMissionChecklist(initial, mission.id, {
    type: "edit", id: first.id, title: "Read definitions", instruction: "Review the notes.", minutes: 20,
  });
  assert.equal(edited.missions[0].steps[0].title, "Read definitions");
  assert.equal(edited.missions[0].steps[0].id, first.id);
  assert.equal(edited.missions[0].rewardOpportunityId, mission.rewardOpportunityId);
  assert.equal(edited.missions[0].xp, mission.xp);
  assert.equal(initial.missions[0].steps[0].title, first.title);
  const id = mission.id + ":custom:one";
  const added = editMissionChecklist(edited, mission.id, { type: "add", id, title: "Solve a proof", instruction: "", minutes: 10 });
  assert.equal(added.missions[0].steps.at(-1)?.id, id);
  assert.equal(editMissionChecklist(added, mission.id, { type: "remove", id }).missions[0].steps.length, mission.steps.length);
  const moved = editMissionChecklist(edited, mission.id, { type: "move", id: second.id, direction: -1 });
  assert.equal(moved.missions[0].steps[0].id, second.id);
});
test("invalid edits, completed work, required assignments and legacy missions are protected", () => {
  assert.equal(editMissionChecklist(initial, mission.id, { type: "edit", id: first.id, title: "", instruction: "", minutes: 5 }), initial);
  for (const protectedMission of [
    { ...mission, evidencePolicy: "required" as const },
    { ...mission, evidencePolicy: undefined },
    { ...mission, learningTargetKey: "source:assignment:question:1" },
    { ...mission, status: "completed" as const },
  ]) {
    const state = { ...initial, missions: [protectedMission] };
    assert.ok(checklistEditingIssue(state, protectedMission));
    assert.equal(editMissionChecklist(state, mission.id, { type: "remove", id: first.id }), state);
  }
  const state = { ...initial, missions: [{ ...mission, steps: mission.steps.map((step, index) => ({ ...step, completed: index !== 0 })) }] };
  assert.equal(editMissionChecklist(state, mission.id, { type: "remove", id: first.id }), state);
  assert.equal(editMissionChecklist(state, mission.id, { type: "move", id: first.id, direction: 1 }), state);
});
test("active linked focus and historical step references cannot be edited away", () => {
  const session = { id: "focus", goalId: goal.id, missionId: mission.id, stepId: first.id,
    focusMinutes: 25, breakMinutes: 5, phase: "focus" as const, status: "active" as const,
    startedAt: "2026-08-24T12:00:00.000Z", endsAt: "2026-08-24T12:25:00.000Z",
    completedAt: null, rewardEligible: false, xpAwarded: false };
  const active = { ...initial, focusSessions: [session] };
  assert.equal(editMissionChecklist(active, mission.id, { type: "remove", id: second.id }), active);
  const history = { ...initial, focusSessions: [{ ...session, status: "cancelled" as const }] };
  assert.equal(editMissionChecklist(history, mission.id, { type: "remove", id: first.id }), history);
  assert.notEqual(editMissionChecklist(history, mission.id, { type: "edit", id: second.id, title: "New", instruction: "", minutes: 10 }), history);
});
