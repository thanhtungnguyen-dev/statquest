# Practical mission engine V5 — implementation notes

Scope: independent StatQuest upgrade; no external services or integration. Retain V4 ranking, confirmed source facts, review anchors, mastery deltas, reward opportunities and canonical Focus accounting.

Changes: reduce template duplication; use simple lecture/tutorial/exam routines only for explicitly named activity contexts; keep source-specific required work intact. New flexible missions support optional notes, legacy and explicit requirements keep strict evidence. Four quick self-reported outcomes reuse the existing feedback classifications. Global automatic ranking stops routine work at the recorded daily budget, but manual practice, urgent work, confirmed tasks and due reviews remain possible. Step minutes are estimates, not proof of learning.

Known limitations: context recognition uses explicit labels and does not infer real schedules or understand arbitrary course content. Existing feedback is self-reported, not independently verified. Checklist editing and recovery routines are implemented. CI for 32766c9 passed 220/220 tests, two 109/109 timezone regressions, lint, typecheck, build and both security audits. Browser verification of each new revision remains required.


Checklist customization: new flexible missions can add, edit, remove and reorder unfinished steps. Completed steps, source-backed tasks, historical Focus links and active linked sessions are protected. Changes preserve mission and reward identity; estimates can change independently of the original reward. Contextual lecture/tutorial/exam routines now use matching objectives and completion criteria. Tests cover state mutation and protection rules. Full regression validation remains pending.


Outcome-based daily stopping: routine automatic recommendations stop for a goal after one completed mission, including completion without any timer. Due reviews, urgent assessments and confirmed tasks remain eligible. Explicit extra practice stays available. Automatic recommendation and mission generation now share candidate eligibility before using manual fallbacks. This is an initial default policy, not a claim that one mission proves mastery.


Recovery composition: flexible practice/review missions now change the actual checklist based on forgotten concepts, time pressure, hints, mistakes or difficulty. Exact required tasks are excluded. Review retains a closed-book opening and final retrieval. Existing budgets, XP, and mastery algorithms are unchanged. Dependency remediation: locked cross-spawn to 7.1.0 (GHSA-ghv9-86vm-4v8m), with matching SHA-512 registry artifact integrity from Microsoft Playwright and NVIDIA NemoClaw and dependency metadata from upstream v7.1.0. The CI security gates remain unchanged. Verification required on new commit.


Long-term personalization: examine the five most recent distinct feedback days within a 28-day window for the exact goal/topic. Repeated specific obstacles require at least two days; generic recent difficulty can reuse a recurring obstacle, whereas recent success or a new specific obstacle prevents stale patterns overriding the learner. No mastery or reward changes, no camera or Focus time used to infer knowledge. The learner's explicit more-challenge action bypasses recovery. Pure history analysis is separated from UI and storage. Policy limits are defaults and need real learner validation.


Portable planning contract v1: explicit host-owned credited seconds, deterministic mission preview with a supplied timestamp, and separate step completion, mission completion and feedback. No timer, XP ledger or UI is required. StatQuest uses the same composer, retaining its legacy reward policy. See portable-learning-contract.md. Integration remains deferred; host transaction, timezone and mapping requirements are documented.


Activity coverage: explicit preview, lecture, tutorial, exam, assignment, project and memorization labels use simple, distinct routines. Normal concept learning/practice/application and closed-book review still use existing domain-specific methods; targeted recovery can supersede flexible routines. Required source tasks retain their exact requirements. No dates or question numbers are invented. Ambiguous technical labels such as assignment operator and project management are not treated as course tasks.
