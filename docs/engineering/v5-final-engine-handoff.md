# StatQuest V5 standalone engine handoff

Status: feature scope implemented as a standalone draft PR, final portability verification pending. No production merge or LockIn mutation. This report does not certify actual host integration or learning efficacy.

## 1. Project state and evidence

Verified code revision: `6a59f11d35e156920d761341b25f4cabc97aeec7`.
PR [#13](https://github.com/thanhtungnguyen-dev/statquest/pull/13), branch `feat/practical-mission-engine-v5`.
Base `c7a7db62ce7894622081a93fc672b768bdf5b283`.
The supplied LockIn v1.0.0 archive was previously inspected, not modified.

| Gate | Observed result at verified revision |
| --- | --- |
| Dependency audit | 0 reported findings |
| Production dependency audit | 0 reported findings |
| TypeScript, lint, build | passed |
| Full tests | 255/255, 0 failed, 0 skipped |
| America/Edmonton regression | 127/127 |
| Asia/Ho_Chi_Minh regression | 127/127 |
| Browser layout/accessibility audit | passed |
| Synthetic planning benchmark | passed; 88.25 ms median, 251.21 ms p95; 15 samples, 12 goals, 240 topics, 10,000 records |
| PR mergeability | clean when inspected; not merged |

Evidence: [CI run](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46821768628), [browser audit](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46821768905). Benchmark is Node 22 in GitHub Actions, not Windows renderer latency. No dependency-audit finding is not a guarantee of security.

The final handoff revision adds relative type imports, independent Node/ES2022 compilation and two additional timezone suites. It must pass its own gates; prior results do not prove that revision.

## 2. Phase log and acceptance matrix

| Scope | Evidence / implementation | Assessment at verified checkpoint |
| --- | --- | --- |
| Context, priority, confirmed source requirements | adaptive-learning, mission-generator; deadline and source regression | verified |
| Practical activity and short workload routines | study-activity; 15/30/45/60-minute scenario coverage | verified synthetic |
| Editable checklist, deferral, adjustment | mission-checklist, portable-learning; protected step and lifecycle tests | verified |
| Feedback, recent and recurring recovery | practical-recovery, study-personalization, learning-map; feedback and retention tests | verified |
| Outcome-based completion and rest | portable-learning; zero-credit completion, review and urgent exceptions | verified |
| Host credit authority | credited-study-focus, lockin-context; duplicates, partial/pruned records, conflicts | verified on fixtures |
| Calendar policy | study-calendar; local/offset/date boundary tests | verified on fixtures |
| Daily workspace action | lockin-context; active Focus, urgent work, Memory, rest and Plan consistency | verified on fixtures |
| Deterministic acceptance and history protection | portable-learning; stale preview, retries, no-op protections | verified |
| Existing application quality gates | pinned CI/browser runs above | verified |
| Independent compilation without DOM/path aliases | tsconfig.learning-engine.json | pending final revision gate |
| Actual learner effectiveness, Windows runtime, host persistence/migration | requires real host implementation and real use | not verified; separate integration scope |

Manual inspection of the six logged 60-minute scenarios found focused action sequences for preview, tutorial, assignment, exam, project and vocabulary. They provide an achievable result and check step without inventing course facts. Short scopes and recovery are tested; no longitudinal learner study is available. Do not assign an evidence-free >90 score or mark the original full prompt accepted without its exact rubric and mandatory gates. The earlier handoff's complete LockIn scope remains separate.

## 3. Portable dependency closure

Copy the following modules together into an isolated host namespace, not over LockIn's existing files:
```
portable-learning.ts
lockin-context.ts
adaptive-learning.ts
mission-generator.ts
progress.ts
study-records.ts
study-calendar.ts
mission-checklist.ts
learning-map.ts
credited-study-focus.ts
practical-recovery.ts
study-activity.ts
study-personalization.ts
types.ts
```
All are under `src/lib/`. The type-only aliases have been removed. Do not bring in StatQuest UI, timer, storage, adventure profile, assets, Next.js or source extraction workers merely to use the planner. Some DTOs retain legacy optional reward fields; portable missions disable those rewards. Keep regression fixtures from adaptive-learning, mission-generator, progress, mission-checklist, portable-learning, study-calendar, study-personalization, practical-recovery, study-activity, learning-engine-audit, lockin-context and lockin-study-day tests. Preserve existing StatQuest regression tests during future changes.

## 4. Decisions and host transaction sequence

- LockIn remains sole owner of canonical Focus seconds, rank, Plan Board, Memory, backups, timezone preference and desktop UI.
- Use explicit stable Plan-to-goal/mission links. Do not infer identity from title or tag. Do not add Plan-focused seconds to daily totals.
- Read a consistent host snapshot using `inspectLockInStudyDay`. Preserve active focus/break; show diagnostic link issues and alternatives.
- Preview with `planPortableMission`, accept using `acceptPortableMission` on a fresh revision. Atomically create exactly one corresponding Plan card and mapping. Repeated acceptance must not create another card.
- For checklist edits, completion, adjustments and deferral, preserve prior record and linked Focus history. Host applies the returned learning state and updates the card/link together; do not infer mastery from Done or elapsed timer.
- Record feedback as a separate optional action using `recordPortableFeedback`; honor the current configured calendar and persisted completion day. No additional timer or XP.
- Keep Memory review cap and scheduling independent. No automatic duplicate review cards.
- Keep legacy source-backed assignment constraints; don't create questions or deadlines without evidence.

## 5. Known issues / integration gates

The source archive uses a 300-session detail cap and may not record the credited day for partial stops. Global totals remain authoritative; historical attribution cannot be reconstructed from missing records. Old timestamp-only mission history uses the current calendar fallback. Deferring work preserves prior checked steps in history but a newly generated mission is not a continuation of that checklist. Five active missions maximum remains a deliberate policy. Assessment proximity and activity label recognition are heuristics; no generated coursework facts are guaranteed without confirmed material.

Host still needs durable schema and migration, atomic persistence, explicit link repair UX, replay/reload testing, backup/rollback, Windows/Electron validation and final usability review. Do not automatically write to existing user data. The original exact standalone prompt/rubric was not available as a distinct source at this checkpoint; the available requirements were tracked against the acceptance matrix, not silently substituted with a guessed score. No final >90/100 claim.

## 6. Run and verify

```sh
npm ci
npm run typecheck
npx --no-install tsc -p tsconfig.learning-engine.json
npm run lint
npm test
npm run build
```
Use the existing CI security gates, both timezone suites and browser audit; don't disable checks. For host integration, first inspect the latest source and obtain approval for that separate phase. Validate the same workflows on the actual Windows app without changing its design or canonical data model. Record the exact revision, actual results and unresolved blockers before accepting any release.
