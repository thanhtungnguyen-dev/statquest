import assert from "node:assert/strict";
import test from "node:test";
import { practicalRecovery } from "../src/lib/practical-recovery.ts";
import type { MissionFeedback, MissionFeedbackReason } from "../src/lib/types.ts";

const feedback = (reason: MissionFeedbackReason): MissionFeedback => ({
  difficulty: "about-right", confidence: 3, reasons: [reason],
  submittedAt: "2026-08-24T12:00:00.000Z",
});

test("different problems select distinct actionable recovery checklists", () => {
  const examples = [
    ["forgot-concepts", "forgot", /Recall what you remember/],
    ["ran-out-of-time", "time", /Choose one priority/],
    ["needed-hints", "hints", /Try without hints/],
    ["mistakes", "mistakes", /Review previous mistakes/],
  ] as const;
  for (const [reason, key, pattern] of examples) {
    const result = practicalRecovery("practice", feedback(reason), "Proof structure");
    assert.equal(result?.reason, key);
    assert.match(result?.steps.map(step => step.title).join(" ") ?? "", pattern);
    assert.match(result?.steps[0].instruction ?? "", /Stay on Proof structure/);
    assert.equal(result?.steps.length, 4);
  }
});

test("review starts and ends with recall regardless of the previous obstacle", () => {
  for (const reason of ["forgot-concepts", "ran-out-of-time", "needed-hints", "mistakes"] as const) {
    const result = practicalRecovery("review", feedback(reason), "Quantifiers");
    assert.match(result?.steps[0].instruction ?? "", /before looking at notes/);
    assert.match(result?.steps.at(-1)?.instruction ?? "", /once more without help/);
    assert.ok(result && result.steps.length <= 4);
  }
});

test("successful feedback and unseen learning do not get unnecessary recovery work", () => {
  assert.equal(practicalRecovery("practice", feedback("independent"), "Logic"), null);
  assert.equal(practicalRecovery("learn", feedback("mistakes"), "Logic"), null);
  assert.equal(practicalRecovery("apply", feedback("mistakes"), "Logic"), null);
  assert.equal(practicalRecovery("practice", undefined, "Logic"), null);
  assert.equal(practicalRecovery("practice", { ...feedback("independent"), confidence: 2 }, "Logic")?.reason, "difficult");
});
