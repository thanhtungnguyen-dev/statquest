# Engineering journey

[Back to README](../../README.md) · [Decision engine](decision-engine.md) · [Technology choices](../architecture/decisions.md)

These five case studies connect observed implementation problems to design decisions and regression evidence. The reasoning and alternatives are a retrospective explanation of the code and Git history, not a claim that every alternative was prototyped.

## 1. Choosing the next useful learning task

**Problem.** Several courses compete for attention. A deadline-only queue neglects weak material and retention; a mastery-only ranking can neglect an upcoming exam.

**Initial reasoning and alternatives.** Separate the decision into eligibility (whether work should be offered) and priority (which eligible work is most useful). FIFO is straightforward but context-blind. A learned ranking model could adapt from outcomes but requires reliable training data.

**Refinement.** V2 corrected overly high priorities for mastered topics and indexed history rather than rescanning it per topic. V3 introduced deadline exceptions, one-off assignments, cooldowns and protection for future review dates. V4 aligned planner admission with reference readiness and review counts.

**Implemented solution.** Build goal-history and document-local assessment indexes; filter unavailable, completed or prematurely due work; combine learning need, urgency, feedback, study budget and inactivity into a score; select the best candidate with stable tie-breaking.

**Evidence and remaining work.** Regression tests cover competing priorities, cooldown, assignment completion and deterministic selection. These verify policy behavior, not improved grades. Calibrate weights against anonymized, consented study outcomes and compare against a deadline-only baseline.

[Ranking](../../src/lib/adaptive-learning.ts) · [Tests](../../tests/adaptive-learning.test.ts) · [V2](https://github.com/thanhtungnguyen-dev/statquest/pull/9) · [V3](https://github.com/thanhtungnguyen-dev/statquest/pull/10)

## 2. Translating course documents into trustworthy tasks

**Problem.** A syllabus can contain deadlines, topics, instructions and irrelevant administrative text. Extracted text may be incomplete or ambiguous. Treating every line as a fact can create unrelated assignments or attach progress to the wrong topic.

**Initial reasoning and alternatives.** Separate extraction from interpretation and require confirmation before using reviewed course facts. Keyword-only matching is inexpensive but brittle; a document AI service could improve semantic understanding but introduces cost, privacy and reliability concerns.

**Refinement.** An earlier global top-12 candidate cutoff could discard a valid topic. Reusing a line index could carry confirmation or mastery to a different fact after a document changed. Assessment positions from different documents were not comparable.

**Implemented solution.** Extract locally, recognize structured topics/outcomes/tasks/assessments, retain source references, and allow the learner to confirm them. Use confirmed facts directly for reviewed goals, match assessments within the same document, preserve confirmation only for unchanged source excerpts and avoid unrelated substitutions for source-linked topics. Unreadable files produce an error; legacy unreviewed context retains a separate compatibility path.

**Evidence and remaining work.** Tests cover confirmed facts beyond the old cutoff, short topic names, invalid dates and source replacement. OCR and proximity matching remain heuristic; test real syllabus layouts, scanned PDFs and explicit topic-to-assessment relationships next.

[Extraction](../../src/lib/reference-files.ts) · [Course context](../../src/lib/course-context.ts) · [Mission generator](../../src/lib/mission-generator.ts) · [Tests](../../tests/adaptive-learning.test.ts)

## 3. Turning completed work into meaningful learning progress

**Problem.** Checking a box does not prove understanding. Repeated successes in one sitting can exaggerate mastery; repeated failures should shorten the review interval rather than leave a topic forgotten for weeks.

**Initial reasoning and alternatives.** Treat completion evidence and learner feedback as separate signals. Fixed review intervals are easy to explain but ignore recovery. A calibrated memory model would need longitudinal retrieval data that the project does not have.

**Refinement.** V2 made intervals lapse-aware and rejected older feedback that would overwrite newer progress. V3 preserved the scheduled interval anchor across early retrieval and suppressed additional positive mastery gains from same-day feedback.

**Implemented solution.** Require completed steps and a concrete, mission-relevant reflection. Classify feedback into weak, assisted, success or strong success; bound mastery to 0–100; preserve future review appointments on early success and grow the interval after strong due reviews.

**Evidence and remaining work.** Tests cover recovery, early retrieval, repeated feedback, interval anchors and delayed feedback. Reflection checks are lexical heuristics and confidence is self-reported; neither proves correctness. Add domain-specific objective checks and measure retention rather than treating XP or mastery as academic performance.

[Progress](../../src/lib/progress.ts) · [Learning map](../../src/lib/learning-map.ts) · [Tests](../../tests/progress.test.ts)

## 4. Maintaining consistent time and reward state

**Problem.** Independent modules can disagree about whether work has finished. In V3 a completed Focus period could disappear from recommendation time calculations when the record changed into its break phase. Duplicate reward opportunities and invalid timestamps also threatened local progress consistency.

**Initial reasoning and alternatives.** Derive completion from shared state invariants rather than the visual timer or a single status flag. A separate event ledger would provide stronger history but would require a broader persistence redesign.

**Refinement and implementation.** V4 introduced a shared completed-Focus predicate, validated calendar and completion timestamps, protected streaks against backward updates and prevented duplicate XP for a reward opportunity. Mission allocation reserves a minimum for each step before distributing remaining time by largest remainder.

Example: a 60-minute goal with 25 completed Focus minutes has 35 remaining, including while its break is active. The next recommended mission uses that remaining duration rather than restarting the full budget.

**Evidence and remaining work.** V4 tests verify the break transition, exact duration, duplicate rewards, premature timer confirmation and local-day behavior in two additional time zones. Client-side XP is still editable and local writes are not transactional. Move rewards to an authenticated server transaction if cloud accounts are introduced.

[Shared study rules](../../src/lib/study-records.ts) · [Focus](../../src/lib/focus-sessions.ts) · [Progress](../../src/lib/progress.ts) · [Tests](../../tests/focus-sessions.test.ts) · [V4](https://github.com/thanhtungnguyen-dev/statquest/pull/11)

## 5. Preserving profile identity and recovering safely

**Problem.** A local profile catalog, its authoritative snapshot and a shared compatibility mirror can become inconsistent. A corrupt selected profile must never recover another profile's progress. Deleting a different profile should not switch the active learner.

**Initial reasoning and alternatives.** Keep per-profile identity explicit. A single global snapshot is simpler but cannot safely represent several profiles; IndexedDB or a server database provides stronger transaction boundaries but introduces migration work.

**Refinement and implementation.** V4 restricts mirror recovery to the selected profile ID, writes the authoritative per-profile copy before the mirror and retains the selection when deleting unrelated profiles. Legacy snapshots are normalized rather than intentionally reset.

**Evidence and remaining work.** Tests simulate corrupted selected snapshots, valid same-profile recovery and deletion of an unrelated profile. The approach does not guarantee recovery after storage quota exhaustion, browser data clearing or concurrent tabs. Add an explicit export/import recovery flow and consider transactional local storage.

[Persistence](../../src/lib/storage.ts) · [Storage tests](../../tests/storage.test.ts) · [V4](https://github.com/thanhtungnguyen-dev/statquest/pull/11)

## What the iterations demonstrate

The design progressed from generating useful tasks to enforcing a consistent decision-and-feedback loop across scheduling, document provenance, completion and storage. The next step is not more arbitrary rules: it is collecting trustworthy evidence about recommendation quality and addressing remaining recovery and parsing limitations.

[Verified V4 CI](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46251672282) · [Browser audit](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46251672279)
