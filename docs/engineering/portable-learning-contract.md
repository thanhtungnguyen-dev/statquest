# Portable learning contract (v1)

The rule-based planner is independent of a particular UI or timer. The host owns IDs, user preferences, durable persistence, scheduling UI, and the canonical Focus ledger. This is a boundary prepared for later integration, not an integration of two applications.

## Use
Import `inspectLearningPlan`, `planPortableMission`, `setPortableStepCompletion`, `completePortableMission`, and `recordPortableFeedback` from `src/lib/portable-learning.ts`. Supply a `PortableLearningState` containing goals, missions, mood/moodDate, weeklyReviews, and creditedFocus. No profile, XP balance, streak, React or localStorage required.

- `inspectLearningPlan(state, dateKey)` returns active mission IDs, recommendation, due review count, blocked goals and a simple next action.
- `planPortableMission` returns an uncommitted mission or null. Recommended mode respects eligibility and daily stopping; extra mode represents an explicit user request. Supply a fixed creation timestamp and study date. Persist the returned mission atomically after acceptance, rechecking current state and ID uniqueness. Do not generate duplicate accepted missions on retries.
- `setPortableStepCompletion` records explicit user completion. A timer expiration must not be treated as proof of study.
- `completePortableMission` checks all steps and evidence policy, never credits Focus, never awards XP and does not change mastery.
- `recordPortableFeedback` applies existing self-reported feedback and retention rules, once per completed mission.
- Host ledger records have stable unique ID, goal ID, local calendar date and already credited integer seconds. Identical duplicate IDs count once; conflicting valid copies are excluded. If a day crosses midnight, the host must split credit according to its chosen calendar policy with distinct IDs. Do not pass pauses, breaks, uncredited or overlapping time. An empty ledger is authoritative. Unmapped Focus is not assumed to belong to a goal.

## Limitations
The core still uses existing domain DTOs, including legacy mission reward fields (disabled for portable missions). Calendar calculations support the host's fixed offset or system timezone. Legacy timestamp-only records use that calendar as fallback. Source extraction and file access are outside this boundary. The host must map Plan Board and Calendar records and handle transactions, backups and synchronization; this contract does not implement those functions. It does not calculate rank, manage a camera, start a timer, or prove mastery. Existing legacy UI continues using its original timer and reward accounting. No host integration is claimed until the real host source and regression fixtures are available.

Acceptance requires deterministic replay, one credit source, no XP or timer side effects, feedback idempotence, source safety, due-review exceptions, and parity with the existing engine.


The contract also provides `acceptPortableMission(state, request, preview)` to recompute and reject stale or altered previews, while making retries of an already accepted record a no-op. The host must still commit atomically against a current state revision. `editPortableChecklist` reuses existing checklist guards, accepts host-provided locked mission IDs and protected step IDs, and never touches Focus credits. Completion cannot precede mission creation. The host must pass real Focus protection information; the learning module cannot infer it.


For the supplied LockIn v1.0.0 archive, see [LockIn source compatibility](lockin-source-compatibility.md). The read-only adapter accepts structural host DTOs and confirmed links, uses canonical daily seconds for global workload, and treats Memory review capacity independently. It does not modify the host.


Portable calendar policy: optional studyCalendar uses system local time or fixed offset matching LockIn. Portable completion and feedback record event dates; topic retention uses those dates. Date-only arithmetic uses UTC calendar ordinals, not elapsed 24-hour local periods. Legacy timestamp-only history uses the current calendar as fallback. Host must persist all returned fields and keep calendar policy consistent during preview/acceptance.


## Explicit lifecycle operations
`deferPortableMission` records a user-selected deferral day, preserving checked steps in the abandoned historical record. Routine automatic recommendations for that topic are suppressed only on that calendar day. Urgent/required work remains eligible and manual extra practice is still available. Due counts remain advisory; deferral never rewrites the review date. `adjustPortableMission` uses the shared adjustment composer (less time, challenge, different topic, deliberate review), only for untouched flexible missions without protected step references. Completed/linked steps can instead be retained and remaining steps edited. Both operations reject active host Focus locks and validate event date, never award credit or mastery, and are idempotent on an already replaced/abandoned ID. The host must atomically remap or update the existing Plan card, preserve historical links and never start another timer. These functions are not wired into LockIn yet.


## Independent compilation
The portable entry points are `portable-learning.ts` and `lockin-context.ts`. Their internal runtime dependency closure is listed in [V5 engine handoff](v5-final-engine-handoff.md). Type imports are relative, so no Next.js path alias is required. Run `npx --no-install tsc -p tsconfig.learning-engine.json` to check both entry points in a Node/ES2022 environment without React, Next.js compiler plugins or DOM typings. This verifies a boundary, not an Electron integration or packaged distribution.
