# V5 acceptance matrix — standalone learning engine

Scope: improve the independent learning engine before any host application integration. Do not modify or deploy the host application. A feature implemented in source is not a passed release gate until tests for that revision finish.

| Requirement | Implementation / evidence | Status |
| --- | --- | --- |
| Context-aware topic selection | adaptive-learning.ts; existing eligibility and confirmed-source tests | Implemented |
| Clear 2–4 step missions | mission-generator.ts, study-activity.ts, practical-recovery.ts; label and budget tests | Implemented |
| Preview, learn, tutorial, assignment, exam, project, memorization, review, practice, apply | activity routines + domain approaches + recovery | Implemented |
| User edits checklist | mission-checklist.ts and UI; protected steps, minimum work, reward identity tests | Implemented |
| Outcome-based planning and rest | automatic daily stopping, due review and required-work exceptions | Implemented |
| Simple self-reported feedback | four outcomes and optional detailed feedback | Implemented |
| No mandatory notes for ordinary study | optional evidence policy; strict source tasks and legacy policy retained | Implemented |
| Adaptation from recent and recurring obstacles | practical-recovery.ts and study-personalization.ts | Implemented |
| Retention and mastery invariants | learning-map.ts; prior regression tests and feedback idempotence | Implemented |
| Independent host interface | portable-learning.ts; deterministic previews, safe acceptance, explicit completion and feedback | Implemented |
| One canonical Focus credit source | credited-study-focus.ts; duplicate and conflicting ID tests; no XP/timer side effects | Implemented |
| Existing StatQuest behavior | full CI and browser audit of earlier revisions; rerun latest | Latest verification required |
| Real learner mission quality | synthetic scenario tests are not longitudinal evidence | Pending practical evaluation |
| Actual LockIn integration and host data migration | Requires host source and separate approved merge phase | Deferred / outside standalone scope |
| Final score >90 and release | requires latest CI, browser audit, manual mission review and no blocking issues | Not yet accepted |

Prior verified checkpoints: e12af90 full CI with 225/225 tests and browser audit passed; 1290ca3 full CI and browser audit passed. Record newer evidence only after checking the actual workflow results. No score is assigned solely from test count.


Source-aware compatibility added: `lockin-context.ts` and `lockin-context.test.ts` implement a read-only adapter for the supplied LockIn v1.0.0 archive. Global budget comes from `focus.daily`; dated, explicitly linked credits are attributed conservatively. Host Plan, Memory and learning completion stay separate. Fixed-offset date policy and durable host mapping are still integration requirements. Latest CI and source-specific runtime verification required.


Configured calendar support implemented in study-calendar.ts with fixed-offset and stable event-day tests. Legacy records without saved event days retain calendar-based fallback. Latest CI verification required.


Added a synthetic coursework scenario audit and repeatable planning benchmark (12 goals, 240 topics, 10,000 mission records, 15 samples). Report actual diagnostic output after CI. Synthetic relevance checks are not evidence of real learner outcomes. Performance is a Node benchmark, not a Windows renderer benchmark.


Verified 058c63c: 244/244 tests, 124/124 for each timezone, zero audit findings, build/lint/types passed ([CI](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46818866875)). Synthetic Node 22 benchmark: 81.56 ms median, 212.96 ms p95, 15 samples, 12 goals/240 topics/10,000 missions. Six generated 60-minute routines inspected in the CI log. Added genuinely smaller 15–45-minute activity routines and a read-only LockIn daily action selector. Recheck latest revision before acceptance. User validation and real host runtime remain separate from synthetic tests.


Verified revision 3ef7b33: 247/247 unit/regression tests, 124/124 per timezone, zero dependency findings, CI and browser audit passed. Benchmark median 97.53 ms, p95 268.70 ms (15 samples). Latest revision adds explicit host priority bands for confirmed urgent work and required tasks; confirmed overdue task dates are recognized, while names such as 'Exam tomorrow' are not treated as dates. Existing active timer/break remains first. Medium routines now use distinct preparation steps. Final gate requires latest revision verification and documented user-acceptance limitations.


Verified b432797: 249/249 tests, both 124/124 timezone suites, 0 dependency findings, CI passed. Benchmark median 118.24 ms, p95 165.79 ms (15 samples). Added portable lifecycle actions for explicit deferral and safe adjustment, with deterministic timestamp and host Focus protection tests. Final browser/CI verification required for latest revision. The deferral policy is a product default, not measured learner efficacy.


Verified revision 9f05a6e: [CI](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46821060435) and [browser audit](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46821062460) passed, 252/252 tests, 127/127 in each timezone, no dependency findings; Node 22 benchmark 112.84 ms median / 285.15 ms p95. Manual source audit identified a stale Plan-card recommendation after explicit deferral/replacement; added read-only reconciliation and three regression tests. Latest revision still requires separate verification.


Verified revision 6a59f11: [CI](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46821768628) and [browser audit](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46821768905) passed; 255/255 automated tests, 127/127 for both learner timezones, zero dependency findings; benchmark 88.25 ms median / 251.21 ms p95. PR mergeability reported clean; no merge performed. This is the last verified behavioral checkpoint before portability-only type import and CI changes. See [handoff](v5-final-engine-handoff.md) for scope, evidence and limitations. A standalone no-DOM typecheck and expanded timezone gate have been added; do not claim their result before CI completes.
