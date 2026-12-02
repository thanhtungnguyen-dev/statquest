import assert from "node:assert/strict";
import test from "node:test";
import { identifyStudyActivity, studyActivityRoutine } from "../src/lib/study-activity.ts";
import type { StudyActivity } from "../src/lib/study-activity.ts";

test("explicit activity labels produce simple, distinct routines", () => {
  const labels: [string, StudyActivity, string][] = [
    ["Preview Lecture 12", "preview", "Prepare questions"],
    ["Lecture 12", "lecture", "Work through examples"],
    ["Tutorial 12", "tutorial", "Attempt the tutorial questions"],
    ["Final exam", "exam", "Practice without notes"],
    ["Assignment 2", "assignment", "Check against requirements"],
    ["Build a project", "project", "Test your work"],
    ["English vocabulary", "memorization", "Test yourself"],
    ["Ôn thi MATH 271", "exam", "Review mistakes"],
  ];
  for (const [label, activity, expected] of labels) {
    assert.equal(identifyStudyActivity(label), activity);
    const routine = studyActivityRoutine(activity, label);
    assert.equal(routine.steps.length, 4);
    assert.ok(routine.steps.some(item => item.title === expected));
    assert.ok(routine.steps.every(item => item.instruction.length <= 140));
    assert.equal(new Set(routine.steps.map(item => item.title)).size, routine.steps.length);
    assert.doesNotMatch(JSON.stringify(routine), /due tomorrow|exam in \d+ days/i);
  }
  assert.equal(studyActivityRoutine("preview", "Preview Lecture 12").title, "Preview Lecture 12");
});
test("ordinary technical concepts are not mistaken for coursework", () => {
  for (const label of ["assignment operator", "project management", "test-driven development", "proof by induction", "binary search"]) {
    assert.equal(identifyStudyActivity(label), null);
  }
});
test("routine objects are fresh and can be edited without changing the template", () => {
  const routine = studyActivityRoutine("project", "Project 1");
  routine.steps[0].title = "Changed";
  assert.equal(studyActivityRoutine("project", "Project 1").steps[0].title, "Choose one deliverable");
});
