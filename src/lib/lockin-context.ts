/**
 * Read-only adapter for LockIn v1.0.0 source archive c399d07b...e84499291.
 * Structural DTOs intentionally omit appearance, camera, rank and storage.
 * This module does not modify or import the host app.
 */
import { isCalendarDate } from "./study-records.ts";
import { validateStudyCalendar } from "./study-calendar.ts";
import type { CreditedStudyFocus, DailyMission } from "./types.ts";
import { inspectLearningPlan, type PortableLearningState } from "./portable-learning.ts";

type HostPlanStatus = "backlog" | "ready" | "in_progress" | "in_review" | "done";
type HostPriority = "top" | "high" | "low";
export type LockInPlanItem = {
  id: string;
  number: number;
  title: string;
  note?: string;
  tag?: string;
  priority?: HostPriority;
  status: HostPlanStatus;
  estimate?: number;
  focusedSec?: number;
  checklist?: readonly { id: string; text: string; done: boolean }[];
  createdAt: string;
  doneAt?: string;
};
type HostSession = {
  id: string;
  phase: "focus" | "break";
  status: "active" | "paused" | "break-offer" | "done" | "cancelled";
  taskId?: string;
  creditedSec: number;
  completedFocusDay?: string;
};
type HostMemoryCard = {
  id: string;
  column: "backlog" | "today" | "r1" | "r3" | "r7" | "r14" | "r30" | "done";
  dueAt?: string;
  isReview?: boolean;
};
export type LockInLearningSnapshot = {
  plan: { items: readonly LockInPlanItem[] };
  focus: { sessions: readonly HostSession[]; daily: Readonly<Record<string, number>>; goalMinutes: number };
  cards: readonly HostMemoryCard[];
  settings: { dailyReviewCap: number; tz: { mode: "auto" } | { mode: "offset"; minutes: number } };
  stats: { reviewLog: Readonly<Record<string, { remember: number; forget: number; easy: number }>> };
};
/** User-confirmed stable links only. Never infer a goal from task titles, tags, or camera observations. */
export type LockInPlanLink = { planItemId: string; goalId: string; missionId?: string };
export type LockInLearningBase = Omit<PortableLearningState, "creditedFocus" | "workspaceFocusBudget">;

function validSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function safeCount(value: unknown): number {
  return validSeconds(value) ? value : 0;
}

export function readLockInLearningContext(
  host: LockInLearningSnapshot,
  learning: LockInLearningBase,
  links: readonly LockInPlanLink[],
  today: string,
) {
  if (!isCalendarDate(today)) throw new Error("Invalid LockIn calendar date.");
  validateStudyCalendar(host.settings.tz);
  const goals = new Set(learning.goals.map(goal => goal.id));
  const missionsById = new Map(learning.missions.map(mission => [mission.id, mission]));
  const invalidPlanLinks = new Set<string>();
  const linkByPlan = new Map<string, LockInPlanLink>();
  const conflictingPlans = new Set<string>();
  const planIds = new Set(host.plan.items.map(item => item.id));
  for (const link of links) {
    if (conflictingPlans.has(link.planItemId)) continue;
    if (!planIds.has(link.planItemId) || !goals.has(link.goalId) ||
      (link.missionId && missionsById.get(link.missionId)?.goalId !== link.goalId)) {
      invalidPlanLinks.add(link.planItemId);
      continue;
    }
    const prior = linkByPlan.get(link.planItemId);
    if (prior && (prior.goalId !== link.goalId || prior.missionId !== link.missionId)) {
      conflictingPlans.add(link.planItemId);
      linkByPlan.delete(link.planItemId);
    } else if (!prior) linkByPlan.set(link.planItemId, { ...link });
  }

  // An invalid competing link cannot silently fall back to another mapping.
  for (const id of invalidPlanLinks) linkByPlan.delete(id);
  const bySession = new Map<string, HostSession>();
  const conflictingSessions = new Set<string>();
  for (const session of host.focus.sessions) {
    if (!session.id || conflictingSessions.has(session.id)) continue;
    const prior = bySession.get(session.id);
    if (prior && (prior.taskId !== session.taskId || prior.creditedSec !== session.creditedSec ||
      prior.completedFocusDay !== session.completedFocusDay)) {
      conflictingSessions.add(session.id);
      bySession.delete(session.id);
    } else if (!prior) bySession.set(session.id, session);
  }

  // A normal focus completion has an authoritative day. A cancelled partial
  // session can have real creditedSec but no recorded credit day in this host.
  // Do not guess using startedAt, endsAt, timer minutes or camera quality.
  const datedTotals = new Map<string, number>();
  const candidates: CreditedStudyFocus[] = [];
  let undatedCreditedSessions = 0;
  for (const session of bySession.values()) {
    if (!validSeconds(session.creditedSec) || session.creditedSec === 0) continue;
    if (!isCalendarDate(session.completedFocusDay)) {
      undatedCreditedSessions += 1;
      continue;
    }
    const localDate = session.completedFocusDay!;
    if (localDate > today) continue;
    datedTotals.set(localDate, (datedTotals.get(localDate) ?? 0) + session.creditedSec);
    const link = session.taskId ? linkByPlan.get(session.taskId) : undefined;
    if (link) candidates.push({
      id: "lockin:focus:" + session.id, goalId: link.goalId, localDate, creditedSeconds: session.creditedSec,
    });
  }
  // Daily ledger is authoritative even if detail records were pruned or imported.
  // Reject inconsistent attribution for the entire day instead of guessing allocations.
  const inconsistentDays = [...datedTotals.entries()].filter(([date, seconds]) =>
    !validSeconds(host.focus.daily[date]) || seconds > host.focus.daily[date]).map(([date]) => date).sort();
  const rejected = new Set(inconsistentDays);
  const creditedFocus = candidates.filter(record => !rejected.has(record.localDate)).sort((x, y) => x.id.localeCompare(y.id));
  const dailyValue = host.focus.daily[today] ?? 0;
  const targetSeconds = host.focus.goalMinutes * 60;
  const workspaceFocusBudget = validSeconds(dailyValue) && validSeconds(targetSeconds) && targetSeconds > 0
    ? { localDate: today, targetSeconds, creditedSeconds: dailyValue } : undefined;

  // Existing work stays on the Plan Board; report it instead of recreating tasks.
  const statusOrder: Record<HostPlanStatus, number> = { in_progress: 0, ready: 1, in_review: 2, backlog: 3, done: 4 };
  const priorityOrder = { top: 0, high: 1, low: 3 };
  const openPlanItems = host.plan.items.filter(item => item.status !== "done").map(item => ({
    id: item.id, title: item.title, status: item.status, priority: item.priority ?? null,
    goalId: linkByPlan.get(item.id)?.goalId ?? null,
    missionId: linkByPlan.get(item.id)?.missionId ?? null,
    remainingChecklistItems: (item.checklist ?? []).filter(step => !step.done).length,
  })).sort((x, y) => (priorityOrder[x.priority ?? "low"] - priorityOrder[y.priority ?? "low"]) ||
    statusOrder[x.status] - statusOrder[y.status] || x.id.localeCompare(y.id));

  // Never infer completion from a card status, nor silently revive a deferred mission.
  const planLinkIssues: { planItemId: string; missionId: string | null; kind: "invalid-link" | "conflicting-link" | "inactive-mission" | "card-done-before-mission" | "duplicate-mission-link" }[] = [];
  for (const id of invalidPlanLinks) planLinkIssues.push({ planItemId: id, missionId: null, kind: "invalid-link" });
  for (const id of conflictingPlans) planLinkIssues.push({ planItemId: id, missionId: null, kind: "conflicting-link" });
  const activeCardIdsByMission = new Map<string, string[]>();
  for (const item of host.plan.items) {
    const missionId = linkByPlan.get(item.id)?.missionId;
    const mission = missionId ? missionsById.get(missionId) : undefined;
    if (!mission) continue;
    if (item.status !== "done" && mission.status !== "active") {
      planLinkIssues.push({ planItemId: item.id, missionId: mission.id, kind: "inactive-mission" });
    } else if (item.status === "done" && mission.status === "active") {
      planLinkIssues.push({ planItemId: item.id, missionId: mission.id, kind: "card-done-before-mission" });
    } else if (item.status !== "done" && mission.status === "active") {
      const ids = activeCardIdsByMission.get(mission.id) ?? [];
      ids.push(item.id);
      activeCardIdsByMission.set(mission.id, ids);
    }
  }
  for (const [missionId, ids] of activeCardIdsByMission) {
    if (ids.length > 1) for (const planItemId of ids) planLinkIssues.push({ planItemId, missionId, kind: "duplicate-mission-link" });
  }
  planLinkIssues.sort((a,b) => a.planItemId.localeCompare(b.planItemId) || a.kind.localeCompare(b.kind));

  // Memory cards retain their own daily review cap. These counts are advisory
  // and must not consume or create topic reviews, mastery or Focus credit.
  const reviewCardsInToday = host.cards.filter(card => card.column === "today" && card.isReview === true).length;
  const dueInReviewColumns = host.cards.filter(card => ["r1", "r3", "r7", "r14", "r30"].includes(card.column) &&
    isCalendarDate(card.dueAt) && card.dueAt! <= today).length;
  const log = host.stats.reviewLog[today];
  const reviewedToday = log ? safeCount(log.remember) + safeCount(log.forget) + safeCount(log.easy) : 0;
  const cap = [0, 10, 20, 30, 50].includes(host.settings.dailyReviewCap) ? host.settings.dailyReviewCap : 30;
  const room = cap === 0 ? dueInReviewColumns : Math.max(0, cap - reviewCardsInToday - reviewedToday);
  const memory = { reviewCardsInToday, dueInReviewColumns, reviewedToday,
    returnable: Math.min(room, dueInReviewColumns), deferred: Math.max(0, dueInReviewColumns - room) };

  const state: PortableLearningState = { ...learning, creditedFocus, workspaceFocusBudget, studyCalendar: { ...host.settings.tz }, prioritizeUrgentWork: true };
  return { state, openPlanItems, memory, planLinkIssues, diagnostics: {
    undatedCreditedSessions, inconsistentDays,
    conflictingSessionIds: [...conflictingSessions].sort(),
    conflictingPlanIds: [...conflictingPlans].sort(),
    attributedSecondsToday: creditedFocus.filter(record => record.localDate === today).reduce((sum, record) => sum + record.creditedSeconds, 0),
    // Pruned sessions and unmapped/undated records remain part of the global
    // budget. They cannot establish which topic or goal was studied.
    unattributedSecondsToday: workspaceFocusBudget ? workspaceFocusBudget.creditedSeconds -
      creditedFocus.filter(record => record.localDate === today).reduce((sum, record) => sum + record.creditedSeconds, 0) : null,
    calendarMode: host.settings.tz.mode,
  } };
}

/** Prepare a Plan card draft only. The host assigns the number and persists the link atomically. */
export function lockInPlanDraft(mission: DailyMission, today: string) {
  if (!isCalendarDate(today)) throw new Error("Invalid LockIn calendar date.");
  return {
    title: mission.title,
    note: mission.objective,
    tag: mission.subject,
    status: "ready" as const,
    estimate: mission.steps.reduce((minutes, step) => minutes + step.minutes, 0) / 60,
    checklist: mission.steps.map(step => ({ id: step.id, text: step.title, done: step.completed })),
    createdAt: today,
  };
}

/**
 * One actionable workspace recommendation. Existing work is not a new mission.
 * This is a read-only view model; the host chooses whether to act.
 */
export function inspectLockInStudyDay(
  host: LockInLearningSnapshot, learning: LockInLearningBase,
  links: readonly LockInPlanLink[], today: string,
) {
  const context = readLockInLearningContext(host, learning, links, today);
  const plan = inspectLearningPlan(context.state, today);
  const activeIds = new Set(plan.activeMissionIds);
  const unsafeCards = new Set(context.planLinkIssues.map(issue => issue.planItemId));
  const actionableCards = context.openPlanItems.filter(item => !unsafeCards.has(item.id));
  const activeSession = host.focus.sessions.find(session => session.status === "active" ||
    session.status === "paused" || session.status === "break-offer");
  const linkedActive = actionableCards.find(item => item.missionId !== null && activeIds.has(item.missionId));
  const inProgress = actionableCards.find(item => item.status === "in_progress");
  const top = actionableCards.find(item => item.priority === "top" &&
    (item.status === "ready" || item.status === "in_review"));
  const ready = actionableCards.find(item => item.status === "ready" || item.status === "in_review");
  const budget = context.state.workspaceFocusBudget;
  const budgetMet = budget !== undefined && budget.creditedSeconds >= budget.targetSeconds;
  const reviewCount = context.memory.reviewCardsInToday + context.memory.returnable;
  const action =
    activeSession ? { kind: "resume-focus" as const, sessionId: activeSession.id } :
    plan.recommendation?.priority === "urgent" ? { kind: "study" as const, target: plan.recommendation } :
    linkedActive ? { kind: "resume-plan" as const, planItemId: linkedActive.id } :
    plan.activeMissionIds.length ? { kind: "resume-mission" as const, missionId: plan.activeMissionIds[0] } :
    inProgress ? { kind: "resume-plan" as const, planItemId: inProgress.id } :
    top ? { kind: "open-plan" as const, planItemId: top.id } :
    plan.recommendation?.priority === "required" ? { kind: "study" as const, target: plan.recommendation } :
    plan.recommendation?.kind === "review" ? { kind: "study" as const, target: plan.recommendation } :
    reviewCount > 0 ? { kind: "review-memory" as const, count: reviewCount } :
    !budgetMet && ready ? { kind: "open-plan" as const, planItemId: ready.id } :
    plan.recommendation ? { kind: "study" as const, target: plan.recommendation } :
    plan.nextAction === "resolve" || context.planLinkIssues.length > 0 ? { kind: "resolve" as const } :
    { kind: "rest" as const };
  // Do not silently interrupt the current timer, including a break or break offer.
  // The host can show the pending recommendation beside the active session.
  return { ...context, plan, action };
}
