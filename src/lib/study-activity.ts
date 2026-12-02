/** Explicit user-entered activity labels, not inferred deadlines or syllabus facts. */
export type StudyActivity = "preview" | "lecture" | "tutorial" | "exam" | "assignment" | "project" | "memorization";

type Routine = {
  title: string;
  objective: string;
  steps: { title: string; instruction: string }[];
};

export function identifyStudyActivity(label: string): StudyActivity | null {
  const text = label.normalize("NFKC").trim().toLowerCase();
  if (!text) return null;
  if (/\b(?:preview|pre[- ]?read|prepare for|before)\s+(?:(?:the|next|a)\s+)?(?:lecture|lesson|class)\b|\b(?:lecture|lesson) preview\b|ôn trước bài giảng|chuẩn bị lecture/u.test(text)) return "preview";
  if (/\b(?:exam|midterm|final exam|quiz|test preparation)\b|ôn thi|ôn kiểm tra/u.test(text)) return "exam";
  if (/\b(?:tutorial|recitation|problem set)\b|chuẩn bị tutorial/u.test(text)) return "tutorial";
  if (/^(?:assignment|homework)(?:$|\s*[:#-]|\s+\d+\b)|\b(?:complete|finish|work on|prepare)\s+(?:(?:the|my|an?)\s+)?(?:assignment|homework)\b|làm bài tập/u.test(text)) return "assignment";
  if (/^project(?:$|\s*[:#-]|\s+\d+\b)|\b(?:build|implement|finish|complete|work on)\s+(?:(?:the|my|an?)\s+)?project\b|làm dự án/u.test(text)) return "project";
  if (/\b(?:memori[sz]e|memorization|flashcards?|vocabulary)\b|học thuộc|từ vựng/u.test(text)) return "memorization";
  if (/\b(?:lecture|lesson)\b|bài giảng/u.test(text)) return "lecture";
  return null;
}

const step = (title: string, instruction: string) => ({ title, instruction });

const ROUTINES: Record<StudyActivity, { prefix: string; objective: string; steps: Routine["steps"] }> = {
  preview: {
    prefix: "Preview",
    objective: "Get familiar with the upcoming material and prepare useful questions.",
    steps: [
      step("Review related knowledge", "Recall the concepts you already need for this class."),
      step("Skim the new material", "Read the headings, definitions and main ideas if materials are available."),
      step("Look at an example", "Try one available introductory example or think through a key idea."),
      step("Prepare questions", "Mark the parts you want to understand in class."),
    ],
  },
  lecture: {
    prefix: "Study",
    objective: "Understand the main ideas and practice an example.",
    steps: [
      step("Learn the key ideas", "Read the lecture and identify its main concepts."),
      step("Work through examples", "Use the available lecture examples to understand the method."),
      step("Practice independently", "Attempt a relevant exercise or explain one idea without notes."),
      step("Check your understanding", "Check the result and mark anything that still needs review."),
    ],
  },
  tutorial: {
    prefix: "Prepare for",
    objective: "Attempt the available questions before checking your answers.",
    steps: [
      step("Review the related material", "Review the concepts needed for this tutorial."),
      step("Attempt the tutorial questions", "Try the available questions independently before checking solutions."),
      step("Check your answers", "Correct mistakes and mark any questions you still cannot solve."),
      step("Retry one difficult question", "Try it again without looking at the solution."),
    ],
  },
  exam: {
    prefix: "Prepare for",
    objective: "Practice the important topics and fix weak areas.",
    steps: [
      step("Review key topics", "Identify important topics and gaps using your available course material."),
      step("Practice without notes", "Attempt relevant questions or a mock exam if you have one."),
      step("Review mistakes", "Check answers and identify what caused each error."),
      step("Retry weak questions", "Solve questions you missed without using the answer key."),
    ],
  },
  assignment: {
    prefix: "Work on",
    objective: "Finish the next meaningful part of the actual assignment.",
    steps: [
      step("Read the requirements", "Use the assignment instructions you have and identify unfinished work."),
      step("Choose the next part", "Select a manageable part that moves the assignment toward completion."),
      step("Complete the work", "Work through that part and refer to course material when needed."),
      step("Check against requirements", "Verify the result and note anything still unfinished."),
    ],
  },
  project: {
    prefix: "Work on",
    objective: "Complete one useful project increment and verify it.",
    steps: [
      step("Choose one deliverable", "Identify the next useful result and what it needs to do."),
      step("Build the result", "Implement or create the chosen deliverable."),
      step("Test your work", "Check the result against its intended behavior or requirements."),
      step("Fix and record progress", "Correct important issues and identify the next unfinished part."),
    ],
  },
  memorization: {
    prefix: "Practice",
    objective: "Recall the selected material accurately without relying on notes.",
    steps: [
      step("Recall from memory", "Try to recall the items you already know before opening your notes."),
      step("Study missed items", "Check what you forgot and focus on the difficult items."),
      step("Test yourself", "Use flashcards, questions or a blank page to retrieve the material."),
      step("Review remaining gaps", "Retry missed items without help and mark any that still need practice."),
    ],
  },
};

export function studyActivityRoutine(activity: StudyActivity, label: string): Routine {
  const routine = ROUTINES[activity];
  const clean = label.trim();
  // Keep explicit action phrases rather than producing 'Preview Preview Lecture'.
  const title = /^(?:preview|prepare|study|learn|review|complete|finish|work on|build|implement|memorize|memorise|practice|pre[- ]?read)\b/i.test(clean)
    ? clean : routine.prefix + " " + clean;
  return { title, objective: routine.objective, steps: routine.steps.map(item => ({ ...item })) };
}

/** Reduce actual scope rather than concatenating a full lesson into two steps. */
export function shortStudyActivity(activity: StudyActivity, workload: "easy" | "medium"): Routine["steps"] {
  const compact: Record<StudyActivity, Routine["steps"]> = {
    preview: [
      step("Preview the main ideas", "Skim a small section of the upcoming material and recall related knowledge."),
      step("Prepare questions", "Mark one or two unclear points for class."),
    ],
    lecture: [
      step("Learn one key idea", "Read a small section and work through one available example."),
      step("Check your understanding", "Explain the idea without notes or try one short exercise."),
    ],
    tutorial: [
      step("Attempt one question", "Recall the relevant method and try one available tutorial question independently."),
      step("Check and retry", "Correct the answer and retry its difficult part."),
    ],
    exam: [
      step("Practice one weak topic", "Choose an important topic and attempt a short question without notes."),
      step("Correct and retry", "Find the cause of mistakes and retry the difficult part."),
    ],
    assignment: [
      step("Complete one small part", "Read the actual requirements and finish one manageable part of the assignment."),
      step("Check against requirements", "Verify that part and leave unfinished work clearly identified."),
    ],
    project: [
      step("Build one small increment", "Choose and implement a narrowly scoped improvement."),
      step("Test your work", "Check its intended behavior and correct important issues."),
    ],
    memorization: [
      step("Recall a small set", "Retrieve a few items without notes, then check the ones you missed."),
      step("Test yourself again", "Retry missed items without help."),
    ],
  };
  if (workload === "easy") return compact[activity];
  // A medium block keeps three visible actions and one smaller deliverable.
  const preparation: Record<StudyActivity, { title: string; instruction: string }> = {
    preview: step("Recall previous material", "Recall the prerequisite ideas before opening the upcoming lecture."),
    lecture: step("Choose the section", "Find a small section that addresses your current gap."),
    tutorial: step("Review the relevant method", "Check the definition or rule needed for the chosen problem."),
    exam: step("Identify a weak area", "Choose one important topic from your actual exam material."),
    assignment: step("Identify unfinished work", "Check the actual assignment instructions and choose a part."),
    project: step("Define the expected result", "State what the small change should accomplish."),
    memorization: step("Choose a small set", "Select a few items that need retrieval practice."),
  };
  return [preparation[activity], ...compact[activity]].map(item => ({ ...item }));
}
