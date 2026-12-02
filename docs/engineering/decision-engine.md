# Adaptive decision engine

[Back to README](../../README.md) · [Engineering journey](journey.md)

StatQuest uses deterministic rules, not trained model weights. The engine separates eligibility, scoring, mission construction and feedback. Given identical ranking inputs, it returns the same recommendation; generated records also contain runtime IDs and timestamps.

## 1. Inputs and admission

| Input | Role |
| --- | --- |
| Active goals, topic mastery, review dates | Learning need and retention |
| Confirmed course details | Source identity, outstanding requirements and assessment urgency |
| Mission and Focus history | Cooldown, completed tasks, available time and recovery |
| Local date, weekly targets, mood, feedback | Scheduling context and difficulty |

Before scoring, exclude goals blocked by unreadable or processing reference files. Global recommendations exclude goals with an active mission and stop at five active missions. A topic completed today is not automatically repeated. Non-review topics normally wait two days; an imminent deadline may permit earlier weak-topic practice. Comfortable/mastered topics with a future review date wait unless a deadline is imminent. Confirmed completed one-off requirements and withdrawn reviewed facts are excluded. An untouched broad subject placeholder yields to specific source-linked topics.

Explicit extra practice has a separate path; it can deliberately revisit a topic without repeating completed concrete source assignments. A request to switch topics does not replace the mission if no eligible alternative exists.

## 2. Scoring

Exactly one applicable base score is selected, in this order.

| Condition | Kind | Base |
| --- | --- | ---: |
| Outstanding confirmed requirement | Practice | 175 |
| Due or overdue review | Review | 220 + min(45, overdue days) |
| Early review for an imminent deadline | Review | 95 |
| Weak topic | Practice | 160 |
| Unseen topic | Learn | 120 |
| Learning in progress | Practice | 100 + round((100 − mastery) / 5) |
| Other studied topic | Apply | 60 + round((100 − mastery) / 2) |

Add contextual adjustments:

| Signal | Adjustment |
| --- | ---: |
| Confirmed related assessment in 0–14 days | 150 − 7 × days + round(0.3 × (100 − mastery)) |
| Goal deadline in 0–14 days, if no related assessment | 90 − 4 × days |
| Recent weak / assisted feedback | +20 / +10 |
| Latest weekly next-focus matches topic | +35 |
| Weekly target outstanding / tight time pressure | +4 / +12 |
| Inactivity of at least three days | +3 × days, capped at 24 |
| Same-day abandonment, except urgent work | −12 each, capped at −36 |
| Daily Focus target spent, except urgent or due review | −35 |

Assessment proximity is document-local: the index looks within three extracted line positions of the confirmed topic, choosing the nearest upcoming date in the 14-day window. A nearby line does not necessarily prove a real syllabus relationship. An imminent deadline is within two days. The engine returns at most three learner-facing reasons.

**Worked example (illustrative).** Assume no other bonuses or penalties. A routine review due today starts at 220, a weak topic without a deadline at 160, and an unseen topic linked to an exam in two days at 120 + 150 − 14 + 30 = **286**. The unseen exam topic wins.

~~~mermaid
flowchart TD
    A["Active goals and local state"] --> B["Index mission, Focus and review history"]
    B --> C["Index confirmed course details per goal"]
    C --> D{"Eligible topic?"}
    D -->|No| E["Skip candidate"]
    D -->|Yes| F["Select mission kind and base score"]
    F --> G["Apply contextual adjustments"]
    G --> H["Keep highest score with stable tie-break"]
    H --> I["Return target, difficulty, minutes and reasons"]
    classDef input fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef process fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef guard fill:#fef3c7,stroke:#d97706,color:#451a03
    classDef output fill:#d1fae5,stroke:#059669,color:#064e3b
    class A input
    class B,C,F,G,H process
    class D,E guard
    class I output
~~~

Within one goal, equal scores prefer confirmed source order then topic ID. Across goals, goal position and stable IDs break ties.

### Complexity

Let H be the number of mission, Focus and weekly-review records, D the total confirmed/extracted detail records considered, T the number of candidate topics, R the number of topic source references, and K the total local assessment candidates and position entries inspected. Building history is O(H) expected time using maps/sets; indexing course details is O(D). A one-pass best-candidate scan avoids sorting all T targets. The core indexed ranking work is O(H + D + T + R + K) expected, excluding string processing, repeated references and helper costs. The history and assessment indexes use O(H + D) auxiliary space as an upper bound, plus candidate reference/eligibility data. This is a code-level analysis, not an empirical latency benchmark.

## 3. Mission construction

The generator receives the target and estimated minutes, chooses a confirmed source or suitable subject template, and applies level, mood and relevant feedback guidance. Workload (based on time) and cognitive difficulty are separate. Short missions retain work and verification phases; longer missions include more retrieval/checkpoints.

The time allocator reserves a unit per step, distributes remaining units according to step weights, then assigns leftover units by descending fractional remainder. With k steps this is O(k log k) for sorting; current templates use a small fixed number of steps.

For an illustrative 35-minute three-step practice mission, seven 5-minute units are available. Reserve one per step, distribute the remaining four with weights 0.2, 0.55, 0.25, and assign the leftover unit to the largest remainder. The result is **10, 15, 10 minutes**, summing to 35. With recorded Focus work, the recommended duration is min(daily goal, max(15, remaining time)); when the budget is almost exhausted it may still offer a short optional block.

Reviewed context uses confirmed structured facts. Unreviewed legacy goals retain a raw-source compatibility path. The generator does not invent an exact course assignment when suitable source grounding is unavailable.

## 4. Feedback and retention

| Outcome | Base mastery delta | Next review policy |
| --- | ---: | --- |
| Weak | −6 | 1 day |
| Assisted | +3 | 2 days, with same-day preservation of an earlier near-term date |
| Success | +9 | Previous anchor + 1, bounded to 3–7 days |
| Strong success | +14 | Start at 7 days or double prior interval, capped at 30 |

Non-weak outcomes rated too easy add 2 points. Mastery is clamped to 0–100. Successful early retrieval preserves the existing future appointment and interval anchor; repeated same-day positive feedback does not increase mastery or success count. Old feedback cannot rewind newer study state.

~~~mermaid
flowchart LR
    F["Structured feedback"] --> Q{"Outcome"}
    Q -->|Weak| A["1 day"]
    Q -->|Assisted| B["2 days"]
    Q -->|Success| C["3–7 days"]
    Q -->|Strong| D["7–30 days"]
    A --> U["Update bounded mastery and review date"]
    B --> U
    C --> U
    D --> U
    classDef guard fill:#fef3c7,stroke:#d97706,color:#451a03
    classDef process fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef output fill:#d1fae5,stroke:#059669,color:#064e3b
    class F,Q guard
    class A,B,C,D process
    class U output
~~~

The diagram shows normal scheduling; early success and same-day guards can preserve a pre-existing date.

## 5. Limits and evaluation

The policy balances several learning signals, but its weights are hand-designed. Mastery is a heuristic, not a validated measurement of academic knowledge. Evidence checks establish a minimum reflection quality rather than verifying the work itself. The file extraction and assessment matching rules can misinterpret complex layouts.

Future evaluation should use a consented learner-outcome dataset, compare against deadline-only and fixed-review baselines, and measure task relevance, completion, delayed recall, ranking latency and extraction memory. Do not equate passing tests with pedagogical effectiveness.

**Implementation:** [adaptive-learning.ts](../../src/lib/adaptive-learning.ts), [mission-generator.ts](../../src/lib/mission-generator.ts), [learning-map.ts](../../src/lib/learning-map.ts), [study-records.ts](../../src/lib/study-records.ts), [adaptive tests](../../tests/adaptive-learning.test.ts).


V5 additions are documented in [practical missions](practical-missions-v5.md) and [portable learning contract](portable-learning-contract.md). Routine automatic work now stops after a completed mission or spent daily budget; urgent and due work and confirmed tasks remain eligible. Ordinary study notes are optional. Portable hosts provide their own credited Focus ledger and do not use StatQuest rewards.
