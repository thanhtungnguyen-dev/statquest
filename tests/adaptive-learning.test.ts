import assert from "node:assert/strict";
import test from "node:test";
import {
  countDueReviewTargets,
  recommendNextTarget,
  selectNextTargetForGoal,
  weeklySchedulePressure,
} from "../src/lib/adaptive-learning.ts";
import {
  extractCourseDetails,
  mergeExtractedCourseDetails,
} from "../src/lib/course-context.ts";
import {
  advanceFocusSessions,
  completeLinkedStepFocusInState,
  continueLinkedFocusInState,
  getActiveFocusSession,
  startFocusSessionInState,
} from "../src/lib/focus-sessions.ts";
import {
  applyFeedbackToGoal,
  classifyLearningOutcome,
  quickMissionFeedback,
  missionKindForTopic,
  normalizeLearningTopics,
  syncLearningTopics,
} from "../src/lib/learning-map.ts";
import {
  generateDailyMission,
  generateMissionForGoal,
  missionGenerationIssue,
  replaceActiveMissionInState,
} from "../src/lib/mission-generator.ts";
import {
  applyMissionFeedbackInState,
  continueOldMissionInState,
  skipOldMissionInState,
} from "../src/lib/progress.ts";
import { EMPTY_STATE } from "../src/lib/storage.ts";
import type {
  CourseDetail,
  DailyMission,
  GoalReferenceFile,
  LearningGoal,
  LearningTopic,
  MissionFeedback,
  StatQuestState,
} from "../src/lib/types.ts";

function topic(
  id: string,
  status: LearningTopic["status"],
  overrides: Partial<LearningTopic> = {},
): LearningTopic {
  const attemptCount = status === "unseen" ? 0 : 1;
  return {
    id,
    title: id === "logic" ? "Predicates and quantifiers" : "Proof structure",
    status,
    mastery:
      status === "unseen"
        ? 0
        : status === "weak"
          ? 25
          : status === "learning"
            ? 45
            : status === "comfortable"
              ? 70
              : 90,
    lastStudiedAt: attemptCount ? "2026-08-20T12:00:00.000Z" : null,
    nextReviewDate: null,
    attemptCount,
    successCount: attemptCount,
    sourceReferences: [],
    ...overrides,
  };
}

function goal(overrides: Partial<LearningGoal> = {}): LearningGoal {
  return {
    id: "goal-adaptive",
    category: "learning",
    subject: "Discrete Mathematics",
    currentLevel: "intermediate",
    desiredOutcome: "Write correct proofs",
    minutesPerDay: 60,
    daysPerWeek: 4,
    deadline: "",
    referenceFiles: [],
    courseDetails: [],
    learningTopics: [topic("logic", "unseen"), topic("proofs", "weak")],
    status: "active",
    position: 0,
    createdAt: "2026-08-19T00:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

function targetFor(
  learningGoal: LearningGoal,
  selectedTopic: LearningTopic,
  kind: DailyMission["kind"],
) {
  return {
    goalId: learningGoal.id,
    topicId: selectedTopic.id,
    topicTitle: selectedTopic.title,
    kind,
    difficulty: "medium" as const,
    estimatedMinutes: learningGoal.minutesPerDay,
    reasons: ["Test recommendation"],
  };
}

function generatedMission(
  learningGoal: LearningGoal,
  selectedTopic = learningGoal.learningTopics[0],
  date = "2026-08-24",
): DailyMission {
  return generateDailyMission(
    learningGoal,
    "standard",
    date,
    undefined,
    true,
    { target: targetFor(learningGoal, selectedTopic, missionKindForTopic(selectedTopic, date)) },
  );
}

test("mission kinds follow unseen, weak, due-review, and comfortable rules", () => {
  assert.equal(missionKindForTopic(topic("a", "unseen"), "2026-08-24"), "learn");
  assert.equal(missionKindForTopic(topic("a", "weak"), "2026-08-24"), "practice");
  assert.equal(
    missionKindForTopic(
      topic("a", "comfortable", { nextReviewDate: "2026-08-24" }),
      "2026-08-24",
    ),
    "review",
  );
  assert.equal(missionKindForTopic(topic("a", "mastered"), "2026-08-24"), "apply");
});

test("mission kinds use genuinely distinct learning structures", () => {
  const learningGoal = goal({ minutesPerDay: 60 });
  const selectedTopic = learningGoal.learningTopics[0];
  const missions = (["learn", "practice", "review", "apply"] as const).map((kind) =>
    generateDailyMission(
      learningGoal,
      "standard",
      "2026-08-24",
      undefined,
      true,
      { target: targetFor(learningGoal, selectedTopic, kind) },
    ),
  );

  assert.equal(new Set(missions.map((mission) => mission.steps[0].title)).size, 4);
  assert.match(JSON.stringify(missions[0].steps), /Define and retrieve|guided first attempt/i);
  assert.match(JSON.stringify(missions[1].steps), /Solve independently|Redo the hardest problem/i);
  assert.match(JSON.stringify(missions[2].steps), /closed-book|Retrieve again/i);
  assert.match(JSON.stringify(missions[3].steps), /justify the method|edge or failure case|tradeoff/i);
});

test("each mission kind uses wording that fits the learning domain", () => {
  const cases = [
    {
      subject: "TypeScript Programming",
      patterns: [
        /working example|implementation stages/i,
        /implementation plan|debug/i,
        /behavior, API, or implementation pattern/i,
        /implementation context|failure condition/i,
      ],
    },
    {
      subject: "Discrete Mathematics",
      patterns: [
        /worked example|theorem used/i,
        /definitions, conditions|problem or proof/i,
        /theorem conditions|solution method/i,
        /mathematical setting|counterexample|alternate method/i,
      ],
    },
    {
      subject: "French language",
      patterns: [
        /sentence, exchange|meaning, form/i,
        /grammar, vocabulary|without a script/i,
        /words, forms, meanings|new sentence/i,
        /speaking, writing|register|language choices/i,
      ],
    },
    {
      subject: "Career interview",
      patterns: [
        /model response|evidence, structure/i,
        /response structure|critique/i,
        /criteria, examples|own words/i,
        /professional scenario|realistic follow-up/i,
      ],
    },
    {
      subject: "Biology",
      patterns: [
        /concrete example|explicit stages/i,
        /decision process|hardest part/i,
        /concept, conditions|without help/i,
        /less familiar context|meaningful constraint/i,
      ],
    },
  ];

  for (const [caseIndex, domainCase] of cases.entries()) {
    const learningGoal = goal({
      id: `domain-${caseIndex}`,
      subject: domainCase.subject,
      minutesPerDay: 60,
    });
    const selectedTopic = learningGoal.learningTopics[0];
    for (const [kindIndex, kind] of (["learn", "practice", "review", "apply"] as const).entries()) {
      const mission = generateDailyMission(
        learningGoal,
        "standard",
        "2026-08-24",
        undefined,
        true,
        { target: targetFor(learningGoal, selectedTopic, kind) },
      );
      assert.match(
        JSON.stringify({ objective: mission.objective, steps: mission.steps }),
        domainCase.patterns[kindIndex],
        `${domainCase.subject} ${kind} wording should fit its domain`,
      );
    }
  }
});

test("an explicit source task stays intact across pedagogical mission kinds", () => {
  const requirement = "Complete Questions 1–4 and justify every quantifier rule used";
  const learningGoal = goal({
    minutesPerDay: 60,
    referenceFiles: [{
      id: "practice",
      name: "practice.txt",
      kind: "text",
      mimeType: "text/plain",
      size: 180,
      status: "ready",
      progress: 100,
      extractedText: `Practice: ${requirement}.`,
      extractionError: null,
      addedAt: "2026-08-24T12:00:00.000Z",
    }],
  });
  const selectedTopic = learningGoal.learningTopics[0];

  for (const kind of ["learn", "practice", "review", "apply"] as const) {
    const mission = generateDailyMission(
      learningGoal,
      "standard",
      "2026-08-24",
      undefined,
      true,
      { target: targetFor(learningGoal, selectedTopic, kind) },
    );
    assert.equal(mission.title, requirement);
    assert.match(JSON.stringify(mission.steps), /Questions 1–4/);
    assert.match(mission.learningTargetKey ?? "", /^source:practice:question:/);
  }
});

test("feedback classification distinguishes strong, ordinary, assisted, and weak outcomes", () => {
  const base = {
    difficulty: "about-right" as const,
    submittedAt: "2026-08-24T18:05:00.000Z",
  };
  assert.equal(classifyLearningOutcome({ ...base, confidence: 5, reasons: ["independent"] }), "strong-success");
  assert.equal(classifyLearningOutcome({ ...base, confidence: 3, reasons: ["independent"] }), "success");
  assert.equal(classifyLearningOutcome({ ...base, confidence: 5, reasons: ["needed-hints"] }), "assisted");
  assert.equal(classifyLearningOutcome({ ...base, confidence: 2, reasons: ["independent"] }), "weak");
});

test("workload and XP come from minutes while cognitive difficulty does not", () => {
  const beginner = generatedMission(goal({ currentLevel: "beginner" }));
  const advanced = generatedMission(goal({ currentLevel: "advanced" }));
  assert.equal(beginner.workload, "hard");
  assert.equal(advanced.workload, "hard");
  assert.equal(beginner.xp, 30);
  assert.equal(advanced.xp, 30);
  assert.equal(beginner.difficulty, "medium");
  assert.equal(advanced.difficulty, "medium");

  const beginnerState = {
    ...EMPTY_STATE,
    goals: [goal({ currentLevel: "beginner", learningTopics: [topic("logic", "unseen")] })],
  };
  const advancedState = {
    ...EMPTY_STATE,
    goals: [goal({ currentLevel: "advanced", learningTopics: [topic("logic", "unseen")] })],
  };
  assert.equal(
    generateMissionForGoal(beginnerState, "goal-adaptive", "2026-08-24").missions[0].difficulty,
    "easy",
  );
  assert.equal(
    generateMissionForGoal(advancedState, "goal-adaptive", "2026-08-24").missions[0].difficulty,
    "hard",
  );
});

test("recently completed topics are skipped unless review is deliberately due", () => {
  const learningGoal = goal();
  const recent = {
    ...generatedMission(learningGoal, learningGoal.learningTopics[0], "2026-08-23"),
    status: "completed" as const,
    completedAt: new Date("2026-08-23T18:00:00").toISOString(),
  };
  const state = { ...EMPTY_STATE, goals: [learningGoal], missions: [recent] };
  assert.equal(selectNextTargetForGoal(state, learningGoal.id, "2026-08-24")?.topicId, "proofs");

  const onlyRecent = {
    ...state,
    goals: [{ ...learningGoal, learningTopics: [learningGoal.learningTopics[0]] }],
  };
  assert.equal(selectNextTargetForGoal(onlyRecent, learningGoal.id, "2026-08-24"), null);

  const reviewGoal = {
    ...learningGoal,
    learningTopics: [
      topic("logic", "comfortable", { nextReviewDate: "2026-08-24" }),
    ],
  };
  assert.equal(
    selectNextTargetForGoal(
      { ...state, goals: [reviewGoal] },
      reviewGoal.id,
      "2026-08-24",
    )?.kind,
    "review",
  );
});

test("review due outranks weakness and confirmed nearby assessments add urgency", () => {
  const reference = {
    fileId: "syllabus",
    fileName: "syllabus.txt",
    excerpt: "Topic: Predicates and quantifiers",
  };
  const details: CourseDetail[] = [
    {
      id: "course-detail:syllabus:0:topic",
      kind: "topic",
      title: "Predicates and quantifiers",
      date: null,
      confirmed: true,
      sourceReference: reference,
    },
    {
      id: "course-detail:syllabus:1:assessment",
      kind: "assessment",
      title: "Quiz 1: August 28, 2026",
      date: "2026-08-28",
      confirmed: true,
      sourceReference: {
        ...reference,
        excerpt: "Quiz 1: August 28, 2026",
      },
    },
  ];
  const learningGoal = goal({
    courseDetails: details,
    learningTopics: [
      topic("logic", "comfortable", {
        nextReviewDate: "2026-08-24",
        sourceReferences: [reference],
      }),
      topic("proofs", "weak"),
    ],
  });
  const recommendation = recommendNextTarget(
    { ...EMPTY_STATE, goals: [learningGoal] },
    "2026-08-24",
  );
  assert.equal(recommendation?.topicId, "logic");
  assert.equal(recommendation?.kind, "review");
  assert.ok(recommendation?.reasons.includes("Review due today"));
  assert.ok(recommendation?.reasons.some((reason) => /Quiz in 4 days/i.test(reason)));
});

test("structured details stay unconfirmed until the learner approves them", () => {
  const file: GoalReferenceFile = {
    id: "course-file",
    name: "course.txt",
    kind: "text",
    mimeType: "text/plain",
    size: 200,
    status: "ready",
    progress: 100,
    extractedText:
      "Topic: Predicates and quantifiers\nQuiz 1 date: August 28, 2026\nLearning outcome: Negate quantified statements correctly.",
    extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z",
  };
  const details = extractCourseDetails([file]);
  assert.deepEqual(details.map((detail) => detail.kind), ["topic", "assessment", "outcome"]);
  assert.ok(details.every((detail) => !detail.confirmed));
  assert.equal(details.find((detail) => detail.kind === "assessment")?.date, "2026-08-28");
});

test("reviewed uploads cannot influence planning until a detail is confirmed", () => {
  const file: GoalReferenceFile = {
    id: "course-file",
    name: "course.txt",
    kind: "text",
    mimeType: "text/plain",
    size: 200,
    status: "ready",
    progress: 100,
    extractedText: "Topic: Predicates and quantifiers\nPractice: Complete Questions 1-4.",
    extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z",
  };
  const learningGoal = goal({
    referenceFiles: [file],
    courseDetails: extractCourseDetails([file]),
    courseContextReviewed: true,
  });
  const beforeConfirmation = generatedMission(learningGoal);
  assert.equal(beforeConfirmation.sourceReferences.length, 0);
  assert.doesNotMatch(beforeConfirmation.title, /Questions 1-4/i);

  const confirmedGoal = {
    ...learningGoal,
    courseDetails: learningGoal.courseDetails.map((detail) => ({
      ...detail,
      confirmed: true,
    })),
  };
  const afterConfirmation = generatedMission(confirmedGoal);
  assert.ok(afterConfirmation.sourceReferences.length > 0);
  assert.match(JSON.stringify(afterConfirmation), /Predicates and quantifiers/i);
});

test("refreshing one file does not restore a detail removed from another file", () => {
  const makeFile = (id: string, extractedText: string): GoalReferenceFile => ({
    id,
    name: `${id}.txt`,
    kind: "text",
    mimeType: "text/plain",
    size: 100,
    status: "ready",
    progress: 100,
    extractedText,
    extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z",
  });
  const first = makeFile("first", "Topic: Predicates and quantifiers");
  const second = makeFile("second", "Topic: Proof by contradiction");
  const currentAfterRemoval = extractCourseDetails([first, second]).filter(
    (detail) => detail.sourceReference.fileId !== first.id,
  );
  const refreshed = mergeExtractedCourseDetails(currentAfterRemoval, [second]);
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0].sourceReference.fileId, second.id);
});

test("unrelated source facts from different files are never combined", () => {
  const learningGoal = goal({
    learningTopics: [],
    referenceFiles: [
      {
        id: "questions",
        name: "questions.txt",
        kind: "text",
        mimeType: "text/plain",
        size: 100,
        status: "ready",
        progress: 100,
        extractedText: "Practice: Complete Questions 1–4 and justify every answer carefully.",
        extractionError: null,
        addedAt: "2026-08-24T12:00:00.000Z",
      },
      {
        id: "unrelated",
        name: "biology.txt",
        kind: "text",
        mimeType: "text/plain",
        size: 100,
        status: "ready",
        progress: 100,
        extractedText: "Topic: Cellular respiration and mitochondrial membranes.",
        extractionError: null,
        addedAt: "2026-08-24T12:00:00.000Z",
      },
    ],
  });
  const mission = generateDailyMission(learningGoal, "standard", "2026-08-24");
  assert.equal(mission.title, "Complete Questions 1–4 and justify every answer carefully");
  assert.ok(mission.sourceReferences.every((source) => source.fileId === "questions"));
  assert.doesNotMatch(
    JSON.stringify({ title: mission.title, objective: mission.objective, steps: mission.steps }),
    /Cellular respiration|mitochondrial/i,
  );
});

test("mission feedback updates mastery and review timing without awarding XP", () => {
  const learningGoal = goal({
    learningTopics: [topic("logic", "learning", { mastery: 45 })],
  });
  const mission = {
    ...generatedMission(learningGoal),
    status: "completed" as const,
    completedAt: new Date("2026-08-24T18:00:00").toISOString(),
  };
  const state: StatQuestState = {
    ...EMPTY_STATE,
    goals: [learningGoal],
    missions: [mission],
    totalXp: 130,
  };
  const feedback: MissionFeedback = {
    difficulty: "difficult",
    confidence: 2,
    reasons: ["forgot-concepts"],
    submittedAt: new Date("2026-08-24T18:05:00").toISOString(),
  };
  const once = applyMissionFeedbackInState(state, mission.id, feedback);
  const twice = applyMissionFeedbackInState(once, mission.id, feedback);
  const updated = once.goals[0].learningTopics[0];
  assert.equal(once.totalXp, 130);
  assert.equal(once.streak, state.streak);
  assert.equal(updated.status, "weak");
  assert.equal(updated.nextReviewDate, "2026-08-25");
  assert.equal(once.missions[0].feedback?.confidence, 2);
  assert.equal(twice, once);
});

test("confident repeated success expands the deterministic review interval", () => {
  const learningGoal = goal({
    learningTopics: [topic("logic", "learning", { mastery: 45, successCount: 0 })],
  });
  const feedback: MissionFeedback = {
    difficulty: "about-right",
    confidence: 5,
    reasons: ["independent"],
    submittedAt: new Date("2026-08-24T18:05:00").toISOString(),
  };
  const firstMission = {
    ...generatedMission(learningGoal),
    status: "completed" as const,
    completedAt: new Date("2026-08-24T18:00:00").toISOString(),
  };
  const first = applyFeedbackToGoal(learningGoal, firstMission, feedback);
  assert.equal(first.learningTopics[0].nextReviewDate, "2026-08-31");
  const secondMission = {
    ...generatedMission(first),
    status: "completed" as const,
    completedAt: new Date("2026-08-31T18:00:00").toISOString(),
  };
  const second = applyFeedbackToGoal(first, secondMission, {
    ...feedback,
    submittedAt: new Date("2026-08-31T18:05:00").toISOString(),
  });
  assert.equal(second.learningTopics[0].nextReviewDate, "2026-09-14");
  const third = applyFeedbackToGoal(second, {
    ...generatedMission(second, second.learningTopics[0], "2026-09-14"),
    status: "completed" as const,
    completedAt: new Date("2026-09-14T18:00:00").toISOString(),
  }, {
    ...feedback,
    submittedAt: new Date("2026-09-14T18:05:00").toISOString(),
  });
  assert.equal(third.learningTopics[0].nextReviewDate, "2026-10-12");
  const fourth = applyFeedbackToGoal(third, {
    ...generatedMission(third, third.learningTopics[0], "2026-10-12"),
    status: "completed" as const,
    completedAt: new Date("2026-10-12T18:00:00").toISOString(),
  }, {
    ...feedback,
    submittedAt: new Date("2026-10-12T18:05:00").toISOString(),
  });
  assert.equal(fourth.learningTopics[0].nextReviewDate, "2026-11-11");
});

test("assisted outcomes return sooner than independent success", () => {
  const learningGoal = goal({
    learningTopics: [topic("logic", "learning", { mastery: 45, successCount: 0 })],
  });
  const mission = {
    ...generatedMission(learningGoal),
    status: "completed" as const,
    completedAt: new Date("2026-08-24T18:00:00").toISOString(),
  };
  const assisted = applyFeedbackToGoal(learningGoal, mission, {
    difficulty: "about-right",
    confidence: 5,
    reasons: ["needed-hints"],
    submittedAt: new Date("2026-08-24T18:05:00").toISOString(),
  });
  const independent = applyFeedbackToGoal(learningGoal, mission, {
    difficulty: "about-right",
    confidence: 5,
    reasons: ["independent"],
    submittedAt: new Date("2026-08-24T18:05:00").toISOString(),
  });
  assert.equal(assisted.learningTopics[0].nextReviewDate, "2026-08-26");
  assert.equal(independent.learningTopics[0].nextReviewDate, "2026-08-31");
  assert.ok(assisted.learningTopics[0].mastery < independent.learningTopics[0].mastery);
});

test("completed concrete source tasks do not repeat as ordinary work but remain available for review", () => {
  const sourceReference = {
    fileId: "practice",
    fileName: "practice.txt",
    excerpt: "Practice: Complete Questions 1–4 and justify every quantifier rule used.",
  };
  const referenceFile: GoalReferenceFile = {
    id: "practice",
    name: "practice.txt",
    kind: "text",
    mimeType: "text/plain",
    size: 180,
    status: "ready",
    progress: 100,
    extractedText: sourceReference.excerpt,
    extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z",
  };
  const ordinaryGoal = goal({ referenceFiles: [referenceFile] });
  const first = generateMissionForGoal(
    { ...EMPTY_STATE, goals: [ordinaryGoal] },
    ordinaryGoal.id,
    "2026-08-24",
  ).missions[0];
  const completed = {
    ...first,
    status: "completed" as const,
    completedAt: "2026-08-24T18:00:00.000Z",
  };
  const ordinaryNext = generateMissionForGoal(
    { ...EMPTY_STATE, goals: [ordinaryGoal], missions: [completed] },
    ordinaryGoal.id,
    "2026-08-27",
  ).missions.find((mission) => mission.status === "active")!;
  assert.notEqual(ordinaryNext.learningTargetKey, first.learningTargetKey);

  const reviewTopic = topic("logic", "comfortable", {
    title: "Complete Questions 1–4",
    nextReviewDate: "2026-08-27",
    sourceReferences: [sourceReference],
  });
  const reviewGoal = goal({
    referenceFiles: [referenceFile],
    learningTopics: [reviewTopic],
  });
  const reviewMission = generateMissionForGoal(
    {
      ...EMPTY_STATE,
      goals: [reviewGoal],
      missions: [{ ...completed, goalId: reviewGoal.id, topicId: reviewTopic.id }],
    },
    reviewGoal.id,
    "2026-08-27",
  ).missions.find((mission) => mission.status === "active")!;
  assert.equal(reviewMission.kind, "review");
  assert.equal(reviewMission.learningTargetKey, first.learningTargetKey);
});

test("weekly schedule pressure counts unique study days and stays lower priority than learning need", () => {
  const learningGoal = goal({ daysPerWeek: 5 });
  const completed = {
    ...generatedMission(learningGoal),
    status: "completed" as const,
    completedAt: "2026-08-24T18:00:00.000Z",
  };
  const state = {
    ...EMPTY_STATE,
    goals: [learningGoal],
    missions: [
      completed,
      { ...completed, id: "same-day", completedAt: "2026-08-24T20:00:00.000Z" },
    ],
  };
  const pressure = weeklySchedulePressure(state, learningGoal, "2026-08-27");
  assert.equal(pressure.completedDays, 1);
  assert.equal(pressure.remainingTargetDays, 4);
  assert.equal(pressure.remainingCalendarDays, 4);
  assert.equal(pressure.score, 12);
  assert.match(pressure.reason ?? "", /4 study days remaining/i);

  const recommendation = recommendNextTarget(state, "2026-08-27");
  assert.equal(recommendation?.topicId, "proofs");
  assert.match(recommendation?.reasons.join(" ") ?? "", /difficult last time/i);
});

test("replacement and adjustments preserve one reward opportunity", () => {
  const learningGoal = goal();
  const generated = generateMissionForGoal(
    { ...EMPTY_STATE, goals: [learningGoal] },
    learningGoal.id,
    "2026-08-23",
  );
  const original = generated.missions[0];
  const replaced = replaceActiveMissionInState(
    generated,
    original.id,
    "2026-08-24",
  );
  const firstReplacement = replaced.missions.find((mission) => mission.status === "active")!;
  assert.equal(firstReplacement.rewardOpportunityId, original.rewardOpportunityId);
  assert.equal(firstReplacement.rewardDate, original.rewardDate);
  assert.equal(firstReplacement.xp, original.xp);
  assert.equal(replaced.totalXp, generated.totalXp);
  assert.equal(replaced.missions.find((mission) => mission.id === original.id)?.carryoverDecision, "replaced");

  const adjusted = replaceActiveMissionInState(
    replaced,
    firstReplacement.id,
    "2026-08-24",
    "more-challenge",
  );
  const secondReplacement = adjusted.missions.find((mission) => mission.status === "active")!;
  assert.equal(secondReplacement.rewardOpportunityId, original.rewardOpportunityId);
  assert.equal(
    new Set(
      adjusted.missions
        .filter((mission) => mission.rewardEligible)
        .map((mission) => mission.rewardOpportunityId),
    ).size,
    1,
  );
});

test("Continue and Skip handle old missions without automatic punishment", () => {
  const learningGoal = goal();
  const mission = generatedMission(learningGoal, learningGoal.learningTopics[0], "2026-08-23");
  const state = { ...EMPTY_STATE, goals: [learningGoal], missions: [mission] };
  const continued = continueOldMissionInState(state, mission.id, "2026-08-24");
  assert.equal(continued.missions[0].status, "active");
  assert.equal(continued.missions[0].carryoverDecision, "continued");
  assert.equal(continued.totalXp, 0);

  const skipped = skipOldMissionInState(state, mission.id, "2026-08-24");
  assert.equal(skipped.missions[0].status, "abandoned");
  assert.equal(skipped.missions[0].carryoverDecision, "skipped");
  assert.equal(skipped.totalXp, 0);
});

test("mission-linked Focus stores exact IDs and timer expiry never completes the step", () => {
  const learningGoal = goal();
  const mission = generatedMission(learningGoal);
  const step = mission.steps[0];
  const startedAt = "2026-08-24T12:00:00.000Z";
  let state = startFocusSessionInState(
    { ...EMPTY_STATE, goals: [learningGoal], missions: [mission] },
    "25/5",
    learningGoal.id,
    startedAt,
    "linked-focus",
    { missionId: mission.id, stepId: step.id },
  );
  assert.equal(state.focusSessions[0].missionId, mission.id);
  assert.equal(state.focusSessions[0].stepId, step.id);
  state = advanceFocusSessions(state, Date.parse(startedAt) + 25 * 60_000);
  assert.equal(state.focusSessions[0].status, "ready-to-complete");
  assert.equal(state.missions[0].steps[0].completed, false);

  const completed = completeLinkedStepFocusInState(
    state,
    "linked-focus",
    "2026-08-24T12:25:00.000Z",
  );
  assert.equal(completed.missions[0].steps[0].completed, true);
  assert.equal(completed.totalXp, 5);
});

test("Need another focus block starts a linked session without completing the step", () => {
  const learningGoal = goal();
  const mission = generatedMission(learningGoal);
  const step = mission.steps[0];
  const startedAt = "2026-08-24T13:00:00.000Z";
  let state = startFocusSessionInState(
    { ...EMPTY_STATE, goals: [learningGoal], missions: [mission] },
    "25/5",
    learningGoal.id,
    startedAt,
    "first-block",
    { missionId: mission.id, stepId: step.id },
  );
  state = advanceFocusSessions(state, Date.parse(startedAt) + 25 * 60_000);
  const continued = continueLinkedFocusInState(
    state,
    "first-block",
    "2026-08-24T13:25:00.000Z",
    "second-block",
  );
  const active = getActiveFocusSession(continued.focusSessions);
  assert.equal(active?.id, "second-block");
  assert.equal(active?.missionId, mission.id);
  assert.equal(active?.stepId, step.id);
  assert.equal(continued.missions[0].steps[0].completed, false);
  assert.equal(continued.totalXp, 5);
});


test("mastered topics no longer crowd out unseen work when no review is due", () => {
  const learningGoal = goal({ learningTopics: [topic("mastered", "mastered"), topic("logic", "unseen")] });
  const state = { ...EMPTY_STATE, goals: [learningGoal] };
  assert.equal(recommendNextTarget(state, "2026-08-24")?.topicId, "logic");
});

test("global recommendations exclude goals with active missions and respect the profile cap", () => {
  const first = goal({ id: "first", position: 0 });
  const second = goal({ id: "second", position: 1 });
  const active = generatedMission(first);
  const state = { ...EMPTY_STATE, goals: [first, second], missions: [active] };
  assert.equal(recommendNextTarget(state, "2026-08-24")?.goalId, second.id);
  assert.equal(recommendNextTarget({ ...state, missions: Array.from({ length: 5 }, (_, i) => ({ ...active, id: String(i) })) }, "2026-08-24"), null);
});

test("bounded inactivity breaks otherwise equal priorities in favor of neglected goals", () => {
  const first = goal({ id: "first", position: 0, createdAt: "2026-08-24T12:00:00.000Z" });
  const second = goal({ id: "second", position: 1, createdAt: "2026-08-01T12:00:00.000Z" });
  assert.equal(recommendNextTarget({ ...EMPTY_STATE, goals: [first, second] }, "2026-08-24")?.goalId, second.id);
});

test("future completion records do not suppress today's recommendation", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "unseen")] });
  const mission = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-28T12:00:00.000Z" };
  const state = { ...EMPTY_STATE, goals: [learningGoal], missions: [mission] };
  assert.equal(selectNextTargetForGoal(state, learningGoal.id, "2026-08-24")?.topicId, "logic");
});

test("weak feedback remains weak after normalization even with high mastery", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "mastered", { mastery: 95 })] });
  const mission = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-24T12:00:00.000Z" };
  const updated = applyFeedbackToGoal(learningGoal, mission, {
    difficulty: "difficult", confidence: 2, reasons: ["forgot-concepts"], submittedAt: "2026-08-24T12:05:00.000Z",
  });
  const normalized = normalizeLearningTopics(updated.id, updated.subject, updated.learningTopics);
  assert.equal(normalized[0].status, "weak");
  assert.equal(normalized[0].mastery, 89);
});

test("a lapse resets the strong review interval without erasing lifetime successes", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "weak", {
    mastery: 78, successCount: 12, attemptCount: 15,
    lastStudiedAt: "2026-08-23T12:00:00.000Z", nextReviewDate: "2026-08-24",
  })] });
  const mission = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-24T12:00:00.000Z" };
  const updated = applyFeedbackToGoal(learningGoal, mission, {
    difficulty: "about-right", confidence: 5, reasons: ["independent"], submittedAt: "2026-08-24T12:05:00.000Z",
  });
  assert.equal(updated.learningTopics[0].nextReviewDate, "2026-08-31");
  assert.equal(updated.learningTopics[0].successCount, 13);
});

test("early strong practice cannot prematurely extend an existing review date", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "comfortable", {
    lastStudiedAt: "2026-08-20T12:00:00.000Z", nextReviewDate: "2026-09-03", successCount: 2,
  })] });
  const mission = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-24T12:00:00.000Z" };
  const updated = applyFeedbackToGoal(learningGoal, mission, {
    difficulty: "about-right", confidence: 5, reasons: ["independent"], submittedAt: "2026-08-24T12:05:00.000Z",
  });
  assert.equal(updated.learningTopics[0].nextReviewDate, "2026-09-03");
});

test("older delayed feedback does not rewind newer topic state", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "comfortable", {
    lastStudiedAt: "2026-08-25T12:00:00.000Z", nextReviewDate: "2026-09-01",
  })] });
  const mission = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-24T12:00:00.000Z" };
  assert.equal(applyFeedbackToGoal(learningGoal, mission, {
    difficulty: "difficult", confidence: 1, reasons: ["forgot-concepts"], submittedAt: "2026-08-26T12:05:00.000Z",
  }), learningGoal);
});

test("explicit extra work during cooldown becomes deliberate practice with feedback-specific guidance", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "learning")] });
  const prior = {
    ...generatedMission(learningGoal), status: "completed" as const,
    completedAt: "2026-08-24T12:00:00.000Z",
    feedback: { difficulty: "difficult" as const, confidence: 2 as const, reasons: ["ran-out-of-time" as const], submittedAt: "2026-08-24T12:05:00.000Z" },
  };
  const state = { ...EMPTY_STATE, goals: [learningGoal], missions: [prior] };
  assert.equal(recommendNextTarget(state, "2026-08-24"), null);
  const next = generateMissionForGoal(state, learningGoal.id, "2026-08-24").missions[0];
  assert.equal(next.kind, "practice");
  assert.equal(next.topicId, "logic");
  assert.match(next.steps[0].instruction, /minimum useful deliverable/i);
});

test("time allocation preserves every step and the exact budget across all mission kinds", () => {
  for (const minutes of [15, 16, 25, 30, 31, 45, 59, 60, 90, 125, 240]) {
    const learningGoal = goal({ minutesPerDay: minutes });
    for (const kind of ["learn", "practice", "review", "apply"] as const) {
      const mission = generateDailyMission(learningGoal, "standard", "2026-08-24", undefined, true,
        { target: targetFor(learningGoal, learningGoal.learningTopics[0], kind) });
      assert.equal(mission.steps.reduce((sum, step) => sum + step.minutes, 0), minutes);
      assert.ok(mission.steps.every((step) => step.minutes > 0));
    }
  }
});


test("confirmed source candidates beyond the old global limit remain available", () => {
  const file: GoalReferenceFile = {
    id: "many-topics", name: "topics.txt", kind: "text", mimeType: "text/plain",
    size: 1000, status: "ready", progress: 100, extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z",
    extractedText: Array.from({ length: 16 }, (_, i) => "Topic: Mathematical topic number " + i).concat("Topic: BFS").join("\n"),
  };
  const details = extractCourseDetails([file]).map((detail) => ({ ...detail, confirmed: true }));
  const detail = details.find((candidate) => candidate.title === "BFS")!;
  assert.ok(detail);
  const selected = topic("bfs", "unseen", { title: "BFS", sourceReferences: [detail.sourceReference] });
  const learningGoal = goal({ referenceFiles: [file], courseDetails: details, courseContextReviewed: true, learningTopics: [selected] });
  const mission = generateMissionForGoal({ ...EMPTY_STATE, goals: [learningGoal] }, learningGoal.id, "2026-08-24").missions[0];
  assert.equal(mission.topicId, "bfs");
  assert.ok(mission.sourceReferences.some((source) => source.excerpt === detail.sourceReference.excerpt));
});

test("changed document content cannot inherit confirmation from a reused line index", () => {
  const file: GoalReferenceFile = {
    id: "refresh", name: "refresh.txt", kind: "text", mimeType: "text/plain",
    size: 100, status: "ready", progress: 100, extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z", extractedText: "Topic: Discrete probability",
  };
  const approved = extractCourseDetails([file]).map((detail) => ({ ...detail, confirmed: true }));
  const changed = mergeExtractedCourseDetails(approved, [{ ...file, extractedText: "Topic: Graph connectivity" }]);
  assert.equal(changed[0].title, "Graph connectivity");
  assert.equal(changed[0].confirmed, false);
  const moved = mergeExtractedCourseDetails(approved, [{ ...file, extractedText: "Unrelated introduction line\n" + file.extractedText }]);
  assert.equal(moved[0].confirmed, true);
});

test("assessment dates reject impossible calendar days and parse ordinal month dates", () => {
  const file: GoalReferenceFile = {
    id: "dates", name: "dates.txt", kind: "text", mimeType: "text/plain",
    size: 100, status: "ready", progress: 100, extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z",
    extractedText: "Exam: 2026-02-30\nQuiz: August 31st, 2026\nMidterm: February 29, 2028",
  };
  const dates = extractCourseDetails([file]).map((detail) => detail.date);
  assert.deepEqual(dates, ["2026-08-31", "2028-02-29"]);
});

test("unattempted broad placeholder does not displace a confirmed specific topic", () => {
  const base = goal();
  const detail: CourseDetail = {
    id: "course-detail:syllabus:0:topic", kind: "topic", title: "Graph connectivity",
    confirmed: true, date: null,
    sourceReference: { fileId: "syllabus", fileName: "syllabus.txt", excerpt: "Topic: Graph connectivity" },
  };
  const learningGoal = goal({ courseDetails: [detail], learningTopics: [
    topic("learning-topic:" + base.id + ":subject", "unseen"),
    topic("specific", "unseen", { title: detail.title, sourceReferences: [detail.sourceReference] }),
  ] });
  assert.equal(recommendNextTarget({ ...EMPTY_STATE, goals: [learningGoal] }, "2026-08-24")?.topicId, "specific");
});

test("assessment proximity is evaluated in the document containing each confirmed topic reference", () => {
  const first = { fileId: "a", fileName: "a.txt", excerpt: "Topic: Predicates and quantifiers" };
  const second = { fileId: "b", fileName: "b.txt", excerpt: "Topic: Predicates and quantifiers" };
  const details: CourseDetail[] = [
    { id: "course-detail:a:1:topic", kind: "topic", title: "Predicates and quantifiers", date: null, confirmed: true, sourceReference: first },
    { id: "course-detail:b:20:topic", kind: "topic", title: "Predicates and quantifiers", date: null, confirmed: true, sourceReference: second },
    { id: "course-detail:b:2:assessment", kind: "assessment", title: "Quiz: August 25, 2026", date: "2026-08-25", confirmed: true, sourceReference: { ...second, excerpt: "Quiz: August 25, 2026" } },
  ];
  const learningGoal = goal({ courseDetails: details, learningTopics: [topic("logic", "unseen", { sourceReferences: [first, second] })] });
  const recommendation = recommendNextTarget({ ...EMPTY_STATE, goals: [learningGoal] }, "2026-08-24");
  assert.ok(recommendation);
  assert.ok(!recommendation.reasons.some((reason) => /quiz/i.test(reason)));
});


test("a due review completed today is not recommended again while feedback is pending", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "comfortable", { nextReviewDate: "2026-08-24" })] });
  const completed = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-24T12:00:00.000Z" };
  assert.equal(recommendNextTarget({ ...EMPTY_STATE, goals: [learningGoal], missions: [completed] }, "2026-08-24"), null);
});

test("comfortable material waits for spaced review unless a deadline is imminent", () => {
  const selected = topic("logic", "comfortable", { nextReviewDate: "2026-08-31" });
  const learningGoal = goal({ learningTopics: [selected] });
  assert.equal(recommendNextTarget({ ...EMPTY_STATE, goals: [learningGoal] }, "2026-08-24"), null);
  const urgent = { ...learningGoal, deadline: "2026-08-25" };
  const target = recommendNextTarget({ ...EMPTY_STATE, goals: [urgent] }, "2026-08-24");
  assert.equal(target?.kind, "review");
  assert.ok(target?.reasons.some((reason) => /early retrieval/i.test(reason)));
});

test("an imminent deadline allows next-day recovery practice, not same-day repetition", () => {
  const learningGoal = goal({ deadline: "2026-08-25", learningTopics: [topic("logic", "weak")] });
  const prior = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-23T12:00:00.000Z" };
  const state = { ...EMPTY_STATE, goals: [learningGoal], missions: [prior] };
  assert.equal(recommendNextTarget(state, "2026-08-24")?.kind, "practice");
  const today = { ...prior, completedAt: "2026-08-24T12:00:00.000Z" };
  assert.equal(recommendNextTarget({ ...state, missions: [today] }, "2026-08-24"), null);
});

test("the remaining focus budget is reflected in both recommendation and generated mission", () => {
  const learningGoal = goal({ minutesPerDay: 60 });
  const focus = {
    id: "focus-today", goalId: learningGoal.id, missionId: null, stepId: null,
    focusMinutes: 25, breakMinutes: 5, phase: "focus" as const, status: "completed" as const,
    startedAt: "2026-08-24T12:00:00.000Z", endsAt: "2026-08-24T12:25:00.000Z",
    completedAt: "2026-08-24T12:25:00.000Z", rewardEligible: false, xpAwarded: false,
  };
  const state = { ...EMPTY_STATE, goals: [learningGoal], focusSessions: [focus] };
  const recommended = recommendNextTarget(state, "2026-08-24");
  assert.equal(recommended?.estimatedMinutes, 35);
  const generated = generateMissionForGoal(state, learningGoal.id, "2026-08-24").missions[0];
  assert.equal(generated.steps.reduce((sum, step) => sum + step.minutes, 0), 35);
  assert.equal(state.goals[0].minutesPerDay, 60);
});

test("confirmed standalone requirements become one-off mission candidates", () => {
  const file: GoalReferenceFile = {
    id: "assignment", name: "assignment.txt", kind: "text", mimeType: "text/plain",
    size: 150, status: "ready", progress: 100, extractionError: null,
    addedAt: "2026-08-24T12:00:00.000Z",
    extractedText: "Assignment: Implement graph traversal and test edge cases.",
  };
  const details = extractCourseDetails([file]).map((detail) => ({ ...detail, confirmed: true }));
  const learningGoal = goal({
    referenceFiles: [file], courseDetails: details, courseContextReviewed: true,
    learningTopics: syncLearningTopics("goal-adaptive", "Discrete Mathematics", [], details),
  });
  const state = { ...EMPTY_STATE, goals: [learningGoal] };
  const recommendation = recommendNextTarget(state, "2026-08-24");
  assert.equal(recommendation?.kind, "practice");
  assert.match(recommendation?.topicTitle ?? "", /Implement graph traversal/i);
  const mission = generateMissionForGoal(state, learningGoal.id, "2026-08-24").missions[0];
  assert.ok(mission.learningTargetKey?.startsWith("source:"));
  assert.match(mission.objective, /Implement graph traversal/i);
  const completed = { ...mission, status: "completed" as const, completedAt: "2026-08-24T12:00:00.000Z" };
  assert.equal(recommendNextTarget({ ...state, missions: [completed] }, "2026-08-30"), null);
});

test("unconfirmed historical source topics are not recommended", () => {
  const reference = { fileId: "syllabus", fileName: "syllabus.txt", excerpt: "Topic: Predicates and quantifiers" };
  const learningGoal = goal({
    courseContextReviewed: true,
    courseDetails: [{ id: "detail:1:topic", title: "Predicates and quantifiers", kind: "topic", date: null, confirmed: false, sourceReference: reference }],
    learningTopics: [topic("logic", "weak", { sourceReferences: [reference] })],
  });
  assert.equal(recommendNextTarget({ ...EMPTY_STATE, goals: [learningGoal] }, "2026-08-24"), null);
});

test("source replacement cannot give a new topic the historical topic identifier", () => {
  const reference = { fileId: "syllabus", fileName: "syllabus.txt", excerpt: "Topic: Graph connectivity" };
  const detail: CourseDetail = { id: "course-detail:syllabus:1:topic", title: "Graph connectivity", kind: "topic", confirmed: true, date: null, sourceReference: reference };
  const existing = syncLearningTopics("goal-adaptive", "Math", [], [detail]);
  const replacement = { ...detail, title: "Linear algebra", sourceReference: { ...reference, excerpt: "Topic: Linear algebra" } };
  const next = syncLearningTopics("goal-adaptive", "Math", existing, [replacement]);
  assert.equal(new Set(next.map((candidate) => candidate.id)).size, next.length);
  assert.notEqual(next.find((candidate) => candidate.title === replacement.title)?.id, existing.find((candidate) => candidate.title === detail.title)?.id);
});

test("short learning and review missions retain execution and final retrieval phases", () => {
  const learningGoal = goal({ minutesPerDay: 20 });
  const selected = learningGoal.learningTopics[0];
  const learn = generateDailyMission(learningGoal, "standard", "2026-08-24", undefined, true, { target: targetFor(learningGoal, selected, "learn") });
  assert.match(learn.steps[0].instruction, /guided|solution method|reasoning step/i);
  assert.match(learn.steps[1].instruction, /without notes/i);
  const review = generateDailyMission(learningGoal, "standard", "2026-08-24", undefined, true, { target: targetFor(learningGoal, selected, "review") });
  assert.match(review.steps[0].instruction, /without notes|closed/i);
  assert.match(review.steps[1].instruction, /once more without help/i);
  assert.match(review.evidenceRequirements.join(" "), /closed-book first attempt/i);
});

test("a flexible mission stays on its selected topic rather than asking the learner to choose again", () => {
  const learningGoal = goal({ minutesPerDay: 45 });
  const selected = learningGoal.learningTopics[0];
  const mission = generateDailyMission(learningGoal, "standard", "2026-08-24", undefined, true, { target: targetFor(learningGoal, selected, "practice") });
  assert.match(mission.objective, /Predicates and quantifiers/i);
  assert.match(mission.steps[0].instruction, /Stay on Predicates and quantifiers/i);
  assert.match(mission.evidenceRequirements.join(" "), /independent attempt/i);
});

test("requesting a different topic with no valid alternative preserves the existing mission", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "unseen")] });
  const state = generateMissionForGoal({ ...EMPTY_STATE, goals: [learningGoal] }, learningGoal.id, "2026-08-24");
  assert.equal(replaceActiveMissionInState(state, state.missions[0].id, "2026-08-24", "different-topic"), state);
});


test("early retrieval preserves the original interval anchor through reload and the next due review", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "comfortable", {
    lastStudiedAt: "2026-08-20T12:00:00.000Z", nextReviewDate: "2026-09-03",
    successCount: 2, reviewAnchorDays: 14,
  })] });
  const feedback: MissionFeedback = {
    difficulty: "about-right", confidence: 5, reasons: ["independent"], submittedAt: "2026-08-24T12:05:00.000Z",
  };
  const early = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-24T12:00:00.000Z" };
  const updated = applyFeedbackToGoal(learningGoal, early, feedback);
  const reloaded = { ...updated, learningTopics: normalizeLearningTopics(updated.id, updated.subject, updated.learningTopics) };
  assert.equal(reloaded.learningTopics[0].reviewAnchorDays, 14);
  assert.equal(reloaded.learningTopics[0].nextReviewDate, "2026-09-03");
  const due = { ...generatedMission(reloaded, reloaded.learningTopics[0], "2026-09-03"), status: "completed" as const, completedAt: "2026-09-03T12:00:00.000Z" };
  const result = applyFeedbackToGoal(reloaded, due, { ...feedback, submittedAt: "2026-09-03T12:05:00.000Z" });
  assert.equal(result.learningTopics[0].nextReviewDate, "2026-10-01");
  assert.equal(result.learningTopics[0].reviewAnchorDays, 28);
});

test("extra successful attempts on the same day cannot inflate mastery or postpone review", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "learning", {
    mastery: 45, lastStudiedAt: "2026-08-24T12:00:00.000Z", nextReviewDate: "2026-08-25",
    reviewAnchorDays: 1, successCount: 2,
  })] });
  const mission = { ...generatedMission(learningGoal), status: "completed" as const, completedAt: "2026-08-24T15:00:00.000Z" };
  const result = applyFeedbackToGoal(learningGoal, mission, {
    difficulty: "about-right", confidence: 5, reasons: ["independent"], submittedAt: "2026-08-24T15:05:00.000Z",
  });
  assert.equal(result.learningTopics[0].mastery, 45);
  assert.equal(result.learningTopics[0].successCount, 2);
  assert.equal(result.learningTopics[0].nextReviewDate, "2026-08-25");
});

test("unrelated weekly focus cannot redirect a selected topic", () => {
  const learningGoal = goal();
  const selected = learningGoal.learningTopics[0];
  const mission = generateDailyMission(learningGoal, "standard", "2026-08-24", undefined, true, {
    target: targetFor(learningGoal, selected, "practice"),
    review: { id: "review-unrelated", goalId: learningGoal.id, weekStart: "2026-08-24", win: "", obstacle: "", nextFocus: "Binary search trees", nextMissionPace: "standard", createdAt: "2026-08-24T09:00:00.000Z" },
  });
  assert.doesNotMatch(mission.steps[0].instruction, /Focus this session on Binary search trees/i);
});

test("beginner review does not tell the learner to consult a worked example before retrieval", () => {
  const learningGoal = goal({ currentLevel: "beginner" });
  const selected = learningGoal.learningTopics[0];
  const mission = generateDailyMission(learningGoal, "standard", "2026-08-24", undefined, true,
    { target: targetFor(learningGoal, selected, "review") });
  assert.match(mission.steps[0].instruction, /consult worked examples only during correction/i);
  assert.doesNotMatch(mission.steps[0].instruction, /inspect one fully worked example before/i);
});


test("completed Focus time remains recorded during and after a break", () => {
  const learningGoal = goal();
  const state: StatQuestState = { ...EMPTY_STATE, goals: [learningGoal] };
  const startedAt = new Date(2026, 7, 24, 12).toISOString();
  const focus = {
    id: "break", goalId: learningGoal.id, missionId: null, stepId: null,
    focusMinutes: 25, breakMinutes: 5, phase: "break" as const, status: "active" as const,
    startedAt, endsAt: startedAt, completedAt: startedAt, rewardEligible: true, xpAwarded: true,
  };
  for (const status of ["active", "completed"] as const) {
    const withBreak = { ...state, focusSessions: [{ ...focus, status }] };
    assert.equal(recommendNextTarget(withBreak, "2026-08-24")?.estimatedMinutes, 35);
    assert.equal(weeklySchedulePressure(withBreak, learningGoal, "2026-08-24").completedDays, 1);
  }
  assert.equal(recommendNextTarget({ ...state, focusSessions: [{ ...focus, status: "cancelled" }] }, "2026-08-24")?.estimatedMinutes, 60);
});

test("unreadable references block both recommendation and generation, not unrelated goals", () => {
  const file: GoalReferenceFile = {
    id: "bad", name: "bad.pdf", kind: "pdf", mimeType: "application/pdf",
    size: 100, progress: 0, status: "error", extractionError: "No text",
    extractedText: "", addedAt: "2026-08-24T12:00:00.000Z",
  };
  const blocked = goal({ referenceFiles: [file] });
  const other = goal({ id: "other", position: 1 });
  for (const status of ["error", "extracting"] as const) {
    const badGoal = { ...blocked, referenceFiles: [{ ...file, status }] };
    const state = { ...EMPTY_STATE, goals: [badGoal, other] };
    assert.equal(recommendNextTarget(state, "2026-08-24")?.goalId, other.id);
    assert.equal(selectNextTargetForGoal(state, badGoal.id, "2026-08-24"), null);
    assert.ok(missionGenerationIssue(state, badGoal.id));
    assert.throws(() => generateMissionForGoal(state, badGoal.id, "2026-08-24"));
  }
});

test("invalid review dates do not create NaN priorities or due review counts", () => {
  const learningGoal = goal({ learningTopics: [
    topic("logic", "comfortable", { nextReviewDate: "2026-02-30" }),
    topic("proofs", "weak"),
  ] });
  const state = { ...EMPTY_STATE, goals: [learningGoal] };
  assert.equal(missionKindForTopic(learningGoal.learningTopics[0], "2026-08-24"), "apply");
  assert.equal(countDueReviewTargets(state, "2026-08-24"), 0);
  assert.equal(recommendNextTarget(state, "2026-08-24")?.topicId, "proofs");
  assert.equal(normalizeLearningTopics(learningGoal.id, learningGoal.subject, learningGoal.learningTopics)[0].nextReviewDate, null);
});

test("due review count excludes topics already completed on the local date", () => {
  const learningGoal = goal({ learningTopics: [topic("logic", "comfortable", { nextReviewDate: "2026-08-24" })] });
  const state = { ...EMPTY_STATE, goals: [learningGoal] };
  assert.equal(countDueReviewTargets(state, "2026-08-24"), 1);
  const mission = generateMissionForGoal(state, learningGoal.id, "2026-08-24").missions[0];
  const completed = { ...mission, status: "completed" as const, completedAt: new Date(2026, 7, 24, 12).toISOString() };
  assert.equal(countDueReviewTargets({ ...state, missions: [completed] }, "2026-08-24"), 0);
});

test("ranking is deterministic and does not mutate the input state across varied learning histories", () => {
  for (const status of ["unseen", "weak", "learning", "comfortable", "mastered"] as const) {
    for (const minutesPerDay of [15, 35, 60, 120]) {
      const learningGoal = goal({ minutesPerDay, learningTopics: [topic("logic", status)] });
      const state = { ...EMPTY_STATE, goals: [learningGoal] };
      const original = JSON.stringify(state);
      const first = recommendNextTarget(state, "2026-08-24");
      assert.ok(first);
      assert.deepEqual(recommendNextTarget(structuredClone(state), "2026-08-24"), first);
      const mission = generateMissionForGoal(state, learningGoal.id, "2026-08-24").missions[0];
      assert.equal(mission.topicId, first.topicId);
      assert.equal(mission.kind, first.kind);
      assert.equal(mission.steps.reduce((total, step) => total + step.minutes, 0), first.estimatedMinutes);
      assert.equal(JSON.stringify(state), original);
    }
  }
});


test("quick feedback preserves the four established outcome classifications", () => {
  for (const quality of ["weak", "assisted", "success", "strong-success"] as const) {
    assert.equal(classifyLearningOutcome(quickMissionFeedback(quality, "2026-08-24T12:00:00.000Z")), quality);
  }
});

test("a spent daily budget stops routine suggestions but preserves due review and manual practice", () => {
  const learningGoal = goal({ minutesPerDay: 60 });
  const end = new Date(2026, 7, 24, 12).toISOString();
  const focus = {
    id: "focus-budget", goalId: learningGoal.id, missionId: null, stepId: null,
    focusMinutes: 60, breakMinutes: 5, phase: "focus" as const, status: "completed" as const,
    startedAt: new Date(2026, 7, 24, 11).toISOString(), endsAt: end,
    completedAt: end, rewardEligible: false, xpAwarded: false,
  };
  const state = { ...EMPTY_STATE, goals: [learningGoal], focusSessions: [focus] };
  assert.equal(recommendNextTarget(state, "2026-08-24"), null);
  assert.ok(selectNextTargetForGoal(state, learningGoal.id, "2026-08-24"));
  const dueGoal = { ...learningGoal, learningTopics: [topic("logic", "comfortable", { nextReviewDate: "2026-08-24" })] };
  assert.equal(recommendNextTarget({ ...state, goals: [dueGoal] }, "2026-08-24")?.kind, "review");
  const urgentGoal = { ...learningGoal, deadline: "2026-08-25" };
  assert.ok(recommendNextTarget({ ...state, goals: [urgentGoal] }, "2026-08-24"));
});

test("explicit activity labels generate practical routines without invented deadlines", () => {
  for (const [title, expected] of [["Tutorial 12", /Attempt the tutorial questions/], ["Final exam", /Practice without notes/], ["Lecture 8", /Work through examples/]] as const) {
    const selected = topic("activity", "unseen", { title });
    const g = goal({ minutesPerDay: 60, learningTopics: [selected] });
    const mission = generateDailyMission(g, "standard", "2026-08-24", undefined, true, { target: targetFor(g, selected, "learn") });
    assert.match(mission.steps.map(step => step.title).join(" "), expected);
    assert.equal(mission.topicId, selected.id);
    assert.doesNotMatch(JSON.stringify(mission.steps), /tomorrow|due tomorrow|exam in [0-9]+ days/i);
  }
});


test("finishing routine work without a timer is enough for the daily recommendation", () => {
  const g = goal({ learningTopics: [topic("logic", "learning"), topic("proofs", "unseen")] });
  const mission = { ...generatedMission(g), status: "completed" as const,
    completedAt: new Date(2026, 7, 24, 12).toISOString() };
  const state = { ...EMPTY_STATE, goals: [g], missions: [mission] };
  assert.equal(recommendNextTarget(state, "2026-08-24"), null);
  assert.equal(selectNextTargetForGoal(state, g.id, "2026-08-24")?.topicId, "proofs");
  assert.ok(recommendNextTarget(state, "2026-08-25"));
  const due = { ...g, learningTopics: [g.learningTopics[0], topic("proofs", "comfortable", { nextReviewDate: "2026-08-24" })] };
  const dueState = { ...state, goals: [due] };
  const recommendation = recommendNextTarget(dueState, "2026-08-24");
  assert.equal(recommendation?.kind, "review");
  const generated = generateMissionForGoal(dueState, g.id, "2026-08-24").missions[0];
  assert.equal(generated.topicId, recommendation?.topicId);
  assert.equal(generated.kind, recommendation?.kind);
});


test("feedback changes actual practice steps without changing budget or topic identity", () => {
  const g = goal({ minutesPerDay: 60 });
  const selected = g.learningTopics[0];
  const target = targetFor(g, selected, "practice");
  const regular = generateDailyMission(g, "standard", "2026-08-24", undefined, true, { target });
  const recovered = generateDailyMission(g, "standard", "2026-08-24", undefined, true, {
    target, recentFeedback: { difficulty: "difficult", confidence: 2, reasons: ["mistakes"],
      submittedAt: "2026-08-23T12:00:00.000Z" },
  });
  assert.equal(recovered.steps[0].title, "Review previous mistakes");
  assert.notDeepEqual(regular.steps.map(step => step.title), recovered.steps.map(step => step.title));
  assert.equal(recovered.topicId, regular.topicId);
  assert.equal(recovered.xp, regular.xp);
  assert.equal(recovered.steps.reduce((sum, step) => sum + step.minutes, 0), 60);
});


test("recurring obstacles shape a new mission while explicit challenge overrides recovery", () => {
  const g = goal({ minutesPerDay: 60, learningTopics: [topic("logic", "weak")] });
  const prior = ["2026-08-17", "2026-08-19", "2026-08-20"].map((date, index) => {
    const completedAt = new Date(date + "T12:00:00").toISOString();
    return { ...generatedMission(g, g.learningTopics[0], date), status: "completed" as const, completedAt,
      feedback: { difficulty: "difficult" as const, confidence: 2 as const,
        reasons: index < 2 ? ["mistakes" as const] : [], submittedAt: completedAt } };
  });
  const state = { ...EMPTY_STATE, goals: [g], missions: prior };
  const nextState = generateMissionForGoal(state, g.id, "2026-08-24");
  const next = nextState.missions[0];
  assert.equal(next.steps[0].title, "Review previous mistakes");
  assert.match(next.recommendationReasons.join(" "), /2 recent study days/);
  const adjusted = replaceActiveMissionInState(nextState, next.id, "2026-08-24", "more-challenge").missions[0];
  assert.notEqual(adjusted.steps[0].title, "Review previous mistakes");
  assert.equal(adjusted.rewardOpportunityId, next.rewardOpportunityId);
});


test("preview, assignment, project and memorization labels compose practical missions", () => {
  for (const [title, expected] of [
    ["Preview Lecture 12", "Prepare questions"],
    ["Assignment 2", "Check against requirements"],
    ["Build a project", "Test your work"],
    ["English vocabulary", "Test yourself"],
  ] as const) {
    const selected = topic("activity", "unseen", { title });
    const g = goal({ minutesPerDay: 60, learningTopics: [selected] });
    const mission = generateDailyMission(g, "standard", "2026-08-24", undefined, true, {
      target: targetFor(g, selected, "learn"),
    });
    assert.ok(mission.steps.some(step => step.title === expected));
    assert.equal(mission.topicId, selected.id);
    assert.equal(mission.evidencePolicy, "optional");
    assert.equal(mission.steps.reduce((sum, step) => sum + step.minutes, 0), 60);
  }
});
