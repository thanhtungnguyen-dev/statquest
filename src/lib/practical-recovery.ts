import type { MissionFeedback, MissionKind } from "./types.ts";

type Step = { title: string; instruction: string };
type RecoveryReason = "forgot" | "time" | "hints" | "mistakes" | "difficult";

export type PracticalRecovery = {
  reason: RecoveryReason;
  steps: Step[];
  objective: string;
};

/** A single, concrete learning strategy. Never changes mastery or reward rules. */
export function practicalRecovery(
  kind: MissionKind,
  feedback: MissionFeedback | null | undefined,
  topic: string,
): PracticalRecovery | null {
  if (!feedback || (kind !== "practice" && kind !== "review")) return null;
  const reasons = feedback.reasons;
  const reason: RecoveryReason | null = reasons.includes("forgot-concepts") ? "forgot"
    : reasons.includes("ran-out-of-time") ? "time"
    : reasons.includes("needed-hints") ? "hints"
    : reasons.includes("mistakes") ? "mistakes"
    : feedback.difficulty === "difficult" || feedback.confidence <= 2 ? "difficult" : null;
  if (!reason) return null;

  const plans: Record<RecoveryReason, { objective: string; steps: Step[] }> = {
    forgot: {
      objective: "Recall the key ideas, fill the gaps, and use them again.",
      steps: [
        { title: "Recall what you remember", instruction: "Write or explain the key ideas without notes." },
        { title: "Review the missing ideas", instruction: "Check your material and focus on what you forgot." },
        { title: "Practice one example", instruction: "Try a relevant example or exercise without help." },
        { title: "Check your understanding", instruction: "Correct mistakes and recall the missing ideas again." },
      ],
    },
    time: {
      objective: "Finish one manageable piece of work and check it.",
      steps: [
        { title: "Choose one priority", instruction: "Set a minimum useful deliverable from the available material." },
        { title: "Finish that task", instruction: "Work on the chosen task before starting anything else." },
        { title: "Check the result", instruction: "Verify what you completed and fix important errors." },
        { title: "Mark what remains", instruction: "Note unfinished work for a later session if needed." },
      ],
    },
    hints: {
      objective: "Practice working independently before consulting help.",
      steps: [
        { title: "Recall the method", instruction: "Recall the main idea or method without notes." },
        { title: "Try without hints", instruction: "Make an independent attempt before using help." },
        { title: "Check where you got stuck", instruction: "Use the smallest necessary hint or relevant explanation." },
        { title: "Retry independently", instruction: "Try the difficult part again without the hint." },
      ],
    },
    mistakes: {
      objective: "Understand the cause of earlier errors and verify the correction.",
      steps: [
        { title: "Review previous mistakes", instruction: "Review an earlier mistake if available; otherwise identify a weak point." },
        { title: "Correct the method", instruction: "Check the relevant rule or method and explain the correction." },
        { title: "Try a similar task", instruction: "Apply the corrected method to a fresh example or exercise." },
        { title: "Check the result", instruction: "Verify the result and note any remaining difficulty." },
      ],
    },
    difficult: {
      objective: "Build understanding through a simple example and an independent attempt.",
      steps: [
        { title: "Review the basics", instruction: "Read the key ideas and work through one small example." },
        { title: "Try a similar task", instruction: "Apply the method to an exercise or explain it without help." },
        { title: "Correct the gaps", instruction: "Check your answer and review the parts you found difficult." },
        { title: "Try again", instruction: "Repeat the difficult part independently." },
      ],
    },
  };
  const plan = plans[reason];
  // Spaced review always starts with unaided recall. The targeted strategy
  // is applied afterwards, not before the first retrieval attempt.
  const steps = kind === "review"
    ? [
        { title: "Recall without notes", instruction: "Explain the key ideas or try a familiar task before looking at notes." },
        ...plan.steps.slice(reason === "mistakes" || reason === "difficult" || reason === "time" ? 0 : 1, 3),
        { title: "Recall again", instruction: "Check the gaps, close the material and try once more without help." },
      ].slice(0, 4)
    : plan.steps;
  // Preserve the final recall even when a review plan has extra preparation.
  if (kind === "review") steps[steps.length - 1] = { title: "Recall again", instruction: "Check the gaps, close the material and try once more without help." };
  return {
    reason,
    objective: plan.objective,
    steps: steps.map((step, index) => index === 0
      ? { ...step, instruction: "Stay on " + topic + ". " + step.instruction } : step),
  };
}
