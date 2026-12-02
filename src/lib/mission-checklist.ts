import type { DailyMission, MissionStep, StatQuestState } from "./types.ts";

export type ChecklistAction =
  | { type: "add"; id: string; title: string; instruction: string; minutes: number }
  | { type: "edit"; id: string; title: string; instruction: string; minutes: number }
  | { type: "remove"; id: string }
  | { type: "move"; id: string; direction: -1 | 1 };

export type ChecklistProtection = { readonly lockedMissionIds?: readonly string[]; readonly protectedStepIds?: readonly string[] };
type ChecklistState = Pick<StatQuestState, "missions"> & Partial<Pick<StatQuestState, "focusSessions">>;

export function checklistEditingIssue(state: ChecklistState, mission: DailyMission, protection: ChecklistProtection = {}): string | null {
  if (mission.status !== "active" || mission.xpAwarded) return "Only active missions can be edited.";
  if (mission.evidencePolicy !== "optional" || mission.learningTargetKey?.startsWith("source:")) {
    return "Required coursework and legacy missions keep their original checklist.";
  }
  if (protection.lockedMissionIds?.includes(mission.id) || (state.focusSessions ?? []).some(session => session.missionId === mission.id &&
    (session.status === "active" || session.status === "ready-to-complete"))) {
    return "Finish or cancel the linked Focus session before editing.";
  }
  return null;
}

function linked(state: ChecklistState, missionId: string, stepId: string, protection: ChecklistProtection): boolean {
  // Preserve historical session-to-step references, including cancelled sessions.
  return Boolean(protection.protectedStepIds?.includes(stepId)) || (state.focusSessions ?? []).some(session => session.missionId === missionId && session.stepId === stepId);
}

function validFields(action: { title: string; instruction: string; minutes: number }): boolean {
  return action.title.trim().length > 0 && action.title.trim().length <= 120 &&
    action.instruction.trim().length <= 500 && Number.isInteger(action.minutes) &&
    action.minutes >= 1 && action.minutes <= 240;
}

export function editMissionChecklist<T extends ChecklistState>(
  state: T, missionId: string, action: ChecklistAction, protection: ChecklistProtection = {},
): T {
  const mission = state.missions.find(item => item.id === missionId);
  if (!mission || checklistEditingIssue(state, mission, protection)) return state;
  const steps = [...mission.steps];
  const index = steps.findIndex(step => step.id === action.id);
  if (action.type === "add") {
    if (steps.length >= 12 || index !== -1 || !action.id.startsWith(missionId + ":custom:") ||
      !validFields(action)) return state;
    steps.push({ id: action.id, title: action.title.trim(), instruction: action.instruction.trim(),
      minutes: action.minutes, completed: false } satisfies MissionStep);
  } else {
    const step = steps[index];
    if (!step || step.completed || linked(state, missionId, step.id, protection)) return state;
    if (action.type === "edit") {
      if (!validFields(action)) return state;
      steps[index] = { ...step, title: action.title.trim(), instruction: action.instruction.trim(),
        minutes: action.minutes };
    } else if (action.type === "remove") {
      // Never allow an empty or wholly completed checklist to be manufactured by deleting unfinished work.
      if (steps.length <= 2 || steps.filter(item => !item.completed).length <= 1) return state;
      steps.splice(index, 1);
    } else if (action.type === "move") {
      const next = index + action.direction;
      const neighbor = steps[next];
      if (!neighbor || neighbor.completed || linked(state, missionId, neighbor.id, protection)) return state;
      [steps[index], steps[next]] = [steps[next], steps[index]];
    }
  }
  // Edits retain the original mission ID, reward opportunity, XP, topic and history.
  return { ...state, missions: state.missions.map(item => item.id === missionId ? { ...item, steps } : item) };
}
