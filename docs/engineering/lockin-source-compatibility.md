# LockIn v1.0.0 source compatibility

Source inspected: user-supplied LockIn-source.zip, SHA-256 c399d07b7fbc7cce1c86a1beb75b531d5e4d3ce89fa0f7a285124f2e84499291. Read-only analysis. No host repository, storage key, design or archive changed. Tests use structural fixtures derived from the source, not a running Electron app.

| Host source | Actual behavior | Engine decision |
| --- | --- | --- |
| src/types.ts, src/store.ts | PlanItem uses hours for estimate; checklist uses id/text/done. Focus links by taskId. | Draft maps minutes to hours and stable step IDs; host assigns ID and display number, persists explicit link. |
| src/store.ts FOCUS_TICK_END | Credits daily seconds, sets completedFocusDay; break retains the same session ID and creditedSec. | Read dated creditedSec once, including break phase, never add configured minutes. |
| src/store.ts FOCUS_STOP | Credits partial elapsed seconds after minimum 60s but does not persist completedFocusDay for an early stop. | Include in global daily ledger only; do not guess a per-goal date. |
| src/store.ts pruneSessions | Retains 300 session records. | No historical totals reconstructed from session list. |
| src/lib/rank.ts, CalendarView.tsx | Canonical totals use focus.daily. | Global budget reads that aggregate once; goal credit is a subset, not another total. |
| src/lib/plan.ts | Moving a card to done sets doneAt. | Do not auto-complete learning mission, infer mastery or award Focus. |
| src/lib/review-cap.ts | Memory cap counts cards in Today and already-reviewed cards. | Separate advisory Memory counts; do not consume cap with topic reviews. |
| src/lib/time.ts | Host can use system timezone or a fixed offset. | Explicit host day keys for Focus; mission/feedback fixed-offset alignment is implemented in the portable engine; host persistence still needs verification. |
| src/types.ts | No learning tab, goal/topic schema or mission linkage. | Keep standalone boundary; do not pretend tags/title match a goal. |

## Host integration rules
1. Call the adapter with a consistent read-only snapshot, dateKeyFrom(now, settings.tz), learning state and explicit Plan-to-goal/mission mappings.
2. Show existing open Plan items and memory workload beside recommendations. These are advisory; no second board or automatic tasks are created.
3. Preview a mission and accept it against current state. Persist mission, one Plan card, and mapping atomically; use stable IDs, not titles. The draft does not include a number or ID.
4. Never infer completion from Plan status or timer expiry. User confirms steps and learning completion explicitly; feedback is separate.
5. Use existing canonical Focus reducer and rank accounting unchanged. Do not sum daily totals, session credit and plan.focusedSec.
6. Retain the existing Memory cap and scheduling. Do not create duplicate review cards when showing topic review dates.
7. Before actual merge, implement a durable host-side mapping, explicit completion-day persistence for partial credits if desired, atomic backup/migration and Windows regression tests. Current adapter is intentionally conservative and cannot restore pruned history.


Configured calendar alignment: the adapter passes the exact Auto/fixed-offset policy into the planning engine. Portable completions and feedback persist their event day, and topic updates preserve lastStudiedDay. Existing date-only deadlines and review appointments are not shifted. Legacy timestamp-only records use the selected calendar at read time, not a reconstructed historical offset. Actual host persistence, migration and real Windows verification remain deferred.


Daily action view: `inspectLockInStudyDay` recommends resuming an existing timer, linked Plan card, active mission or ongoing task before suggesting new work. Top ready/review tasks, topic reviews and Memory workload can remain visible after the global goal. Ordinary ready tasks are optional once the budget is met; backlog alone does not prevent rest. This is an initial ordering policy, not inferred deadlines; it never mutates host data. A host can expose all alternatives alongside the recommended action.


Priority conflict policy: preserve an active/paused timer or break offer first. Outside that context, eligible confirmed urgent learning work (goal/assessment within two days or confirmed task overdue/within two days) takes priority over routine board work and Memory. A nonurgent confirmed requirement remains ahead of routine new work, after ongoing work and explicitly top-priority ready cards. Ranking and composition use the same priority bands; no deadline is parsed from a title. Existing five-active-mission limit and same-day anti-duplication remain in place, so blocked work needs an explicit user resolution rather than forced creation. The host must show alternatives and preserve breaks.


Plan-link reconciliation is read-only: `planLinkIssues` reports invalid/conflicting mappings, open cards linked to inactive missions, Done cards linked to active missions, and multiple open cards linked to the same active mission. Affected cards are excluded from automatic card suggestions, but remain visible in `openPlanItems` where applicable. Active Focus is preserved. The host must explicitly repair mappings or update the card in an atomic transaction; the adapter never auto-completes learning, deletes cards or reassigns Focus. If an invalid mapping competes with a valid one, attribution is withheld rather than guessed. Historical credit remains in the global ledger.
