"use client";

import { useState, type FormEvent } from "react";
import type { DailyMission, StatQuestState } from "@/lib/types";
import { checklistEditingIssue, type ChecklistAction } from "@/lib/mission-checklist";

type Props = {
  state: StatQuestState;
  mission: DailyMission;
  onAction: (action: ChecklistAction) => void;
};

export function MissionChecklistEditor({ state, mission, onAction }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [instruction, setInstruction] = useState("");
  const [minutes, setMinutes] = useState("15");
  const issue = checklistEditingIssue(state, mission);
  const canEdit = (id: string) => !mission.steps.find(step => step.id === id)?.completed &&
    !state.focusSessions.some(session => session.missionId === mission.id && session.stepId === id);
  const reset = () => { setEditing(null); setTitle(""); setInstruction(""); setMinutes("15"); };
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (issue) return;
    const fields = { title, instruction, minutes: Number(minutes) };
    if (editing) onAction({ type: "edit", id: editing, ...fields });
    else onAction({ type: "add", id: mission.id + ":custom:" + crypto.randomUUID(), ...fields });
    reset();
  }
  if (mission.evidencePolicy !== "optional") return null;
  return (
    <details className="mission-adjustments">
      <summary>Customize checklist</summary>
      {issue ? <small>{issue}</small> : <>
        <small>Adjust unfinished steps to fit your work. Completed steps and Focus history are preserved.</small>
        <ol className="mission-steps">
          {mission.steps.map((step, index) => (
            <li key={step.id}>
              <div>
                <strong>{step.title}</strong>
                <div className="button-row compact-actions">
                  <button type="button" className="secondary-button" disabled={!canEdit(step.id)}
                    onClick={() => { setEditing(step.id); setTitle(step.title); setInstruction(step.instruction); setMinutes(String(step.minutes)); }}>Edit</button>
                  <button type="button" className="secondary-button" aria-label={"Move " + step.title + " up"}
                    disabled={!canEdit(step.id) || index === 0 || !canEdit(mission.steps[index - 1].id)}
                    onClick={() => onAction({ type: "move", id: step.id, direction: -1 })}>Up</button>
                  <button type="button" className="secondary-button" aria-label={"Move " + step.title + " down"}
                    disabled={!canEdit(step.id) || index === mission.steps.length - 1 || !canEdit(mission.steps[index + 1].id)}
                    onClick={() => onAction({ type: "move", id: step.id, direction: 1 })}>Down</button>
                  <button type="button" className="secondary-button" disabled={!canEdit(step.id) || mission.steps.length <= 2 || mission.steps.filter(item => !item.completed).length <= 1}
                    onClick={() => { onAction({ type: "remove", id: step.id }); if (editing === step.id) reset(); }}>Remove</button>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <form className="evidence-form compact-evidence-form" onSubmit={save}>
          <label>Step title<input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} placeholder="Review lecture notes" /></label>
          <label>Instructions (optional)<textarea rows={2} maxLength={500} value={instruction} onChange={event => setInstruction(event.target.value)} /></label>
          <label>Estimated minutes<input type="number" required min={1} max={240} step={1} value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
          <div className="button-row compact-actions">
            <button className="primary-button" type="submit" disabled={!title.trim() || (!editing && mission.steps.length >= 12)}>{editing ? "Save step" : "Add step"}</button>
            {editing && <button className="secondary-button" type="button" onClick={reset}>Cancel edit</button>}
          </div>
        </form>
      </>}
    </details>
  );
}
