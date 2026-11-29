# StatQuest

[![CI](https://github.com/thanhtungnguyen-dev/statquest/actions/workflows/ci.yml/badge.svg)](https://github.com/thanhtungnguyen-dev/statquest/actions/workflows/ci.yml)

**A local-first adaptive learning workspace powered by a deterministic, rule-based recommendation engine.**

StatQuest turns learning goals, course materials, study history and learner feedback into actionable daily missions. Instead of leaving students to decide what to study next, it ranks learning targets, generates structured tasks, validates completion evidence and adapts subsequent recommendations.

**[Live demo](https://statquest-azure.vercel.app/)** · **[Learning workspace](https://statquest-azure.vercel.app/app)** · [System architecture](#system-architecture) · [Rule-based engine](#adaptive-rule-based-engine)

## What the product does

- **Goal management:** Organize multiple learning goals, deadlines and weekly study targets.
- **Adaptive planning:** Prioritize topics by mastery, review dates, assessment urgency and recent study activity.
- **Grounded mission generation:** Convert learner-confirmed course details into objectives, timed steps, deliverables and completion criteria.
- **Focus sessions:** Track study periods, breaks and mission-linked work.
- **Feedback loop:** Update topic mastery and schedule spaced review based on structured learner feedback.
- **Progress tracking:** Maintain learning history, XP, streaks and weekly study analytics.
- **Two interfaces, one state:** Focus is the default productivity workspace; Adventure is an optional RPG-inspired presentation of the same progress.

## Product tour

| Dashboard | Mission planning |
| --- | --- |
| ![Learning dashboard](docs/screenshots/dashboard.png) | ![Mission generation](docs/screenshots/mission-generation.png) |

| Mission details | Focus mode |
| --- | --- |
| ![Mission details](docs/screenshots/mission-details.png) | ![Focus mode](docs/screenshots/focus-mode.png) |

Screenshots illustrate the application and may show an earlier interface.

## System architecture

StatQuest separates presentation, learning decisions, document processing, state transitions and persistence. The current MVP executes the learning logic in the browser, without a dedicated backend or an LLM inference service.

~~~mermaid
flowchart TD
    User[Goals and learner preferences] --> UI[Next.js / React workspace]
    Files[PDF / DOCX / TXT / images] --> Extract[Browser-side text extraction]
    Extract --> Context[Structured course details]
    Context --> Confirm[Learner confirmation]
    Confirm --> Map[Learning topics and mastery]
    UI --> Rank[Adaptive ranking engine]
    Map --> Rank
    State[(Browser-local learning state)] --> Rank
    Rank --> Mission[Rule-based mission generator]
    Confirm --> Mission
    Mission --> Work[Mission steps and Focus sessions]
    Work --> Evidence[Evidence validation]
    Evidence --> Progress[Completion and XP / streak updates]
    Progress --> Feedback[Structured learner feedback]
    Feedback --> Mastery[Mastery and spaced review]
    Mastery --> State
    Progress --> State
    Map --> State
    UI --> State
    State --> Views[Focus / Adventure / Analytics]
~~~

| Layer | Implementation | Responsibility |
| --- | --- | --- |
| Presentation | Next.js 16, React 19, TypeScript, CSS Modules | Landing page, goal planning, Focus and Adventure |
| Domain logic | TypeScript modules | Ranking, mission generation, goal lifecycle and learning feedback |
| Document processing | PDF.js, Mammoth, Tesseract.js | Text extraction and OCR in the browser |
| State transitions | Typed domain functions | Evidence validation, mission completion, XP and session lifecycle |
| Persistence | Browser localStorage | Per-profile state, history, versioned migration |
| Quality and deployment | Node.js test runner, ESLint, TypeScript, GitHub Actions, Vercel | Automated checks and web delivery |

The central workspace is implemented in `src/app/page.tsx` and exposed at `/app`. The welcome page is served through `src/proxy.ts` and `src/app/welcome/`.

## Adaptive rule-based engine

The engine uses explicit scoring rules rather than learned model weights. Its recommendations are explainable, reproducible for the same ranking inputs and easy to adjust independently of the UI.

### 1. Select the next learning target

[adaptive-learning.ts](src/lib/adaptive-learning.ts) ranks candidate topics across active goals. It chooses a mission type from the topic's learning state, combines base priority with contextual bonuses, and returns the highest-ranked candidate with up to three learner-facing reasons.

| Topic condition | Mission kind | Base priority |
| --- | --- | ---: |
| Review due or overdue | Review | 220 + overdue days (bonus capped at 45) |
| Outstanding confirmed course requirement | Practice | 175 |
| Comfortable/mastered topic with an imminent deadline and a future review date | Early review | 95 |
| Weak topic | Practice | 160 |
| Unseen topic | Learn | 120 |
| Topic in progress | Practice | 100 + round((100 − mastery) / 5) |
| Other studied topic | Apply | 60 + round((100 − mastery) / 2) |

Contextual adjustments are additive:

| Signal | Additional score |
| --- | ---: |
| Related confirmed assessment within 14 days | 150 − 7 × days remaining + round(0.3 × (100 − mastery)) |
| Goal deadline within 14 days, when no matching assessment applies | 90 − 4 × days remaining |
| Topic matches the latest weekly review's next focus | 35 |
| Weekly study target still outstanding | 4 |
| Weekly study target under tight time pressure (instead of 4) | 12 |
| Goal without study activity for at least three days | 3 × inactive days, capped at 24 |
| Recent weak / assisted outcome | 20 / 10 |
| Repeated same-day skips, except urgent work | −12 per skip, capped at −36 |
| Recorded daily focus budget exhausted, except urgent or due review | −35 |

Automatic ranking never recommends a topic already completed today, including a due review awaiting feedback. Non-review topics normally have a two-day cooldown; imminent assessments or goal deadlines (within two days) can allow earlier weak-topic or in-progress practice. Comfortable and mastered topics with future scheduled reviews are withheld unless a deadline justifies early retrieval. Completed confirmed one-off requirements are excluded from automatic ranking. Global recommendations exclude goals with an active mission and respect the five-active-mission limit; explicit extra practice remains available without repeating completed concrete assignments.

The engine subtracts recorded focus minutes from the daily target and recommends the remaining duration, with a minimum optional block of 15 minutes bounded by the configured goal duration. It does not silently increase the daily goal. Ties within a goal favor source order, then topic ID; across goals, goal position and stable IDs break ties. A single history index, document-local assessment index and one-pass candidate selection avoid repeated history scans. Future completion records are ignored. Unattempted broad subject placeholders do not displace specific source-linked topics.

For example, an unseen topic with a related confirmed exam in two days scores **120 + (150 − 7 × 2 + 30) = 286** before other bonuses, outranking a review due today (220) when all other factors are equal.

### 2. Generate a mission

[mission-generator.ts](src/lib/mission-generator.ts) combines the selected target with available study time, learner level, current mood, pace, recent weekly review and confirmed course context.

~~~mermaid
flowchart TD
    A[Active goal] --> B{Mission already active or limit reached?}
    B -->|Yes| Stop[Reuse existing mission or reject request]
    B -->|No| C[Rank eligible topics]
    C --> D{Usable course context?}
    D -->|Yes| E[Build source-grounded mission]
    D -->|No usable source| F[Use subject template when appropriate or request better context]
    E --> G[Adjust difficulty and workload]
    F --> G
    G --> H[Allocate study minutes and define evidence]
    H --> I[Create mission and persist state]
~~~

The generator distinguishes **cognitive difficulty** from **workload**. Difficulty depends on learning level, topic status, mood and mission type; workload and XP are derived from the study-time plan. A weighted largest-remainder allocator reserves time for every step, preserves the exact study budget and gives review missions more retrieval time. The latest completed topic-specific feedback adds corrective strategies (recall, smaller checkpoints, independent retries, error analysis or transfer practice). Mission generation follows the selected topic and duration, rather than asking the learner to choose a different weakness. Short sessions preserve an execution phase and final verification; review begins with closed-book retrieval before correction. Long sessions use manageable focus checkpoints. A weekly focus preference cannot redirect an already selected, unrelated topic. Generated missions include objectives, timed steps, evidence requirements, completion criteria, recommendation reasons and reward eligibility.

### 3. Adapt through feedback and spaced review

[learning-map.ts](src/lib/learning-map.ts) translates confidence, perceived difficulty and feedback reasons into a learning outcome. Mastery is bounded between 0 and 100; the review interval is recalculated after feedback.

| Learning outcome | Base mastery change | Next review |
| --- | ---: | --- |
| Weak | −6 | 1 day |
| Assisted | +3 | 2 days |
| Success | +9 | Previous interval + 1, bounded to 3–7 days |
| Strong success | +14 | Start at 7 days; double the previous successful interval after a due review, capped at 30 days |

Non-weak outcomes receive an additional 2 mastery points when the mission was rated too easy. Weak results can mark a topic as weak regardless of its previous mastery. A weak or assisted outcome shortens the review interval without erasing prior successes. Successful early practice preserves an existing future review date and the original interval anchor, so the next on-time strong review can expand it correctly. Same-day repeated successes do not inflate mastery or spaced success counts; same-day practice remains available. Delayed feedback cannot rewind a newer topic state, and explicitly weak topics and review anchors survive reload. Older local profiles without an anchor infer it from existing dates. The updated topic state feeds the next ranking cycle.

This is a heuristic learning model, not a statistically calibrated estimate of actual academic ability.

## Course-material processing

~~~mermaid
flowchart LR
    Input[Reference file] --> Validate[Type and size checks]
    Validate --> Parse[PDF / DOCX / TXT / OCR]
    Parse --> Details[Extract topics / outcomes / tasks / assessments]
    Details --> Confirm[User review and confirmation]
    Confirm --> Ground[Ground mission in confirmed context]
    Parse -->|Insufficient text| Error[Actionable extraction error]
~~~

- Supported inputs: PDF, DOCX, TXT, PNG and JPG.
- Reference limits: five files per goal, 10 MiB per file and a 50,000-character extracted-text limit.
- Course details must be confirmed by the learner before being used as course-specific facts.
- Source excerpts remain internal provenance; raw uploaded files are not retained by the local persistence layer.
- Unusable extraction or insufficient context is surfaced instead of inventing course-specific assignments.
- Reviewed goals use all confirmed structured facts, including short topic names such as BFS, without a global top-12 truncation. A specific source-linked topic cannot silently substitute an unrelated assignment.
- Document refresh preserves confirmation only for identical source excerpts; changed content requires new confirmation. Invalid calendar dates are rejected before assessment scoring.
- Confirmed task facts participate in ranking as one-off requirements and retain their source identity. Completing one removes it from automatic recommendations. Replaced source facts receive distinct topic identifiers instead of inheriting unrelated mastery, and withdrawn confirmations cannot drive new course-specific suggestions.
- Legacy goals without reviewed course context retain their existing raw-source path for backward compatibility.

Implementation: [reference-files.ts](src/lib/reference-files.ts), [course-context.ts](src/lib/course-context.ts) and [mission-generator.ts](src/lib/mission-generator.ts).

## Domain model and state management

~~~mermaid
erDiagram
    LEARNER_PROFILE ||--o{ LEARNING_GOAL : owns
    LEARNING_GOAL ||--o{ LEARNING_TOPIC : tracks
    LEARNING_GOAL ||--o{ REFERENCE_FILE : includes
    LEARNING_GOAL ||--o{ COURSE_DETAIL : confirms
    LEARNING_GOAL ||--o{ DAILY_MISSION : generates
    DAILY_MISSION ||--o{ MISSION_STEP : contains
    DAILY_MISSION ||--o| EVIDENCE : submits
    DAILY_MISSION ||--o| FEEDBACK : receives
    LEARNING_GOAL ||--o{ WEEKLY_REVIEW : records
    LEARNER_PROFILE ||--o{ FOCUS_SESSION : records
~~~

This diagram describes logical TypeScript entities, not a deployed relational database. The canonical types are in [types.ts](src/lib/types.ts); [storage.ts](src/lib/storage.ts) handles profile-specific snapshots, normalization and migration from older formats.

### Business rules and reliability

| Invariant | Enforcement |
| --- | --- |
| At most one active mission per goal and five per profile | Mission generation guards |
| At most five reward-eligible mission opportunities per local date | Reward opportunity tracking |
| Mission steps must be complete before submission | Completion validation |
| Evidence must be sufficiently specific and mission-relevant | Length, lexical diversity, relevance and concrete-content checks |
| Optional evidence URLs must use HTTP or HTTPS | URL validation |
| Repeated completion must not award mission XP again | Status and reward guards |
| Feedback can only update a completed mission once | Feedback state validation |
| Older feedback cannot rewind a newer topic state | Completion timestamp guard |
| Repeated same-day positive feedback cannot inflate mastery | Local-date guard |
| Early review cannot postpone an existing review appointment | Persisted review interval anchor |
| Completed one-off requirements are not automatically assigned again | Source-fact completion index |
| Every generated mission step receives time; step budgets sum to the requested duration | Weighted budget allocation |
| Focus and Adventure share the same progress | Common domain state and persistence |
| Existing learning history survives supported schema upgrades | Versioned normalization and migration |

Evidence checks are deterministic heuristics, not proof that a learner completed the claimed work. Local state and XP are client-controlled; these guards are not a server-side security boundary.

## Source map

| Module | Responsibility |
| --- | --- |
| [adaptive-learning.ts](src/lib/adaptive-learning.ts) | Candidate scoring, scheduling pressure, next-target selection |
| [mission-generator.ts](src/lib/mission-generator.ts) | Templates, source grounding, pacing, workload and reward constraints |
| [learning-map.ts](src/lib/learning-map.ts) | Topic state, mastery, outcome classification and review intervals |
| [goals.ts](src/lib/goals.ts) | Goal lifecycle and completion |
| [progress.ts](src/lib/progress.ts) | Evidence, completion, feedback, XP and streak transitions |
| [focus-sessions.ts](src/lib/focus-sessions.ts) | Timestamp-derived focus timers, breaks and session rewards |
| [study-analytics.ts](src/lib/study-analytics.ts) | Weekly learning analytics |
| [storage.ts](src/lib/storage.ts) | Local profile isolation, persistence and migration |
| [types.ts](src/lib/types.ts) | Shared domain contracts |

## Engineering decisions and trade-offs

| Decision | Why | Trade-off |
| --- | --- | --- |
| Deterministic rules over model inference | Predictability, explainability, low runtime overhead and regression testing | Requires manually designed rules and calibration |
| Browser-local persistence | No account setup or dedicated database for the MVP | No cross-device synchronization or trusted server state |
| Learner-confirmed document context | Reduces unsupported course-specific recommendations | Adds a manual confirmation step |
| Shared domain state across both interfaces | Avoids duplicate learning logic and divergent progress | Requires consistent state contracts across UI modes |
| Domain modules separate from UI | Easier to test, maintain and evolve learning policies | Some orchestration remains in the client workspace |

Further context: [Architecture overview](docs/architecture/overview.md), [Architecture decisions](docs/architecture/decisions.md), [Product specification](PRODUCT.md) and [Release notes](docs/OPTIMIZED_RELEASE.md).

## Run locally

Requirements: Node.js 22+ and npm.

~~~bash
git clone https://github.com/thanhtungnguyen-dev/statquest.git
cd statquest
npm ci
npm run dev
~~~

Open [http://localhost:3000](http://localhost:3000) or the workspace at [http://localhost:3000/app](http://localhost:3000/app). No database credentials or LLM API key are required for the local learning workflow.

## Testing and continuous integration

~~~bash
npm run typecheck
npm run lint
npm test
npm run build
~~~

The [GitHub Actions workflow](.github/workflows/ci.yml) installs dependencies and runs these checks for pushes and pull requests targeting main. The repository includes automated coverage for mission generation, progression, reference processing, storage migration and UI behavior. Passing CI does not establish complete browser compatibility, usability or production security.

## Current scope and future architecture

StatQuest is a single-device, local-first MVP. It does not currently provide generative-AI tutoring, secure account authentication, cloud synchronization or trusted server-side reward verification. Clearing browser storage may erase progress. Document extraction can be incomplete and recommendations require learner judgment.

A future production architecture could introduce authenticated API services, PostgreSQL persistence, user-scoped access controls, transactional progress updates and asynchronous document processing. These are proposed extensions, not deployed capabilities.

The existing separation between UI, domain rules and persistence provides a foundation for that evolution without requiring a different learning model.

## Author

Thanh Tung Nguyen · Computer Science student

Developed as an educational and software engineering portfolio project.
