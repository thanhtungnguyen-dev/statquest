<div align="center">
  <img src="public/branding/statquest-app-icon.svg" alt="StatQuest logo" width="84" />
  <h1>StatQuest</h1>
  <p><strong>Know what to study next. Make the next step count.</strong></p>
  <p>A local-first learning workspace with an explainable, rule-based recommendation engine.</p>
  <p>
    <a href="https://statquest-azure.vercel.app/">Live demo</a> ·
    <a href="https://statquest-azure.vercel.app/app">Open workspace</a> ·
    <a href="docs/architecture/overview.md">Architecture</a> ·
    <a href="docs/engineering/journey.md">Engineering journey</a>
  </p>
  <p>
    <a href="https://github.com/thanhtungnguyen-dev/statquest/actions/workflows/ci.yml"><img src="https://github.com/thanhtungnguyen-dev/statquest/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
    <img src="https://img.shields.io/badge/Next.js-16.4.6-111827?logo=nextdotjs" alt="Next.js 16.4.6" />
    <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  </p>
</div>

## Why I built this

Having a study plan is not the same as knowing what to study next. Students often have several courses, approaching deadlines, unfinished assignments and topics they have already forgotten. A calendar tells them when something is due; a checklist tells them what remains. Neither necessarily tells them which learning action is most valuable today.

StatQuest turns this decision into a software problem: combine the learner's goals, course material, study history and feedback, choose a useful next task, and make its completion measurable. The aim is to spend less time planning and more time learning.

## Product overview

| Capability | Value |
| --- | --- |
| Adaptive planning | Choose what to learn, practice, review or apply next. |
| Course-aware missions | Translate confirmed course material into timed tasks and concrete deliverables. |
| Focus and feedback | Complete work, reflect on difficulty and adapt the next session. |
| Learning history | Track mastery, review dates, study time, XP and streaks in one place. |

| Learning dashboard | Mission planning |
| :---: | :---: |
| ![Learning dashboard](docs/screenshots/dashboard.png) | ![Mission planning](docs/screenshots/mission-generation.png) |
| **Mission details** | **Focus room** |
| ![Mission details](docs/screenshots/mission-details.png) | ![Focus room](docs/screenshots/focus-mode.png) |

<sub>Repository screenshots illustrate existing functionality and may predate the latest interface.</sub>

## System design

The deployed MVP uses Next.js to deliver the application over HTTPS. Learning decisions and document extraction run in the browser; profile data stays in browser-local storage. There is no deployed learning API, cloud database, secure account authentication or LLM inference service.

~~~mermaid
flowchart TD
    H["Vercel / Next.js"] -->|"HTTPS: application assets"| UI["React workspace"]
    subgraph B["Browser — learning runtime"]
      UI --> C["Goals and learning context"]
      F["Course files"] --> X["PDF / DOCX / OCR extraction"]
      X --> V["Learner confirmation"]
      V --> C
      C --> R["Adaptive decision engine"]
      S[("Local profile state")] --> R
      R --> M["Mission generator"]
      M --> W["Focus and evidence"]
      W --> P["Completion and feedback"]
      P --> S
      S --> UI
    end
    classDef host fill:#334155,stroke:#94a3b8,color:#fff
    classDef ui fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef process fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef review fill:#fef3c7,stroke:#d97706,color:#451a03
    classDef data fill:#d1fae5,stroke:#059669,color:#064e3b
    class H host
    class UI,C ui
    class F,X,R,M process
    class V,W,P review
    class S data
~~~

| Layer | Responsibility |
| --- | --- |
| Presentation | React workspace, Focus and Adventure views over the same state. |
| Decision engine | Validate eligibility, score topics and select the next learning action. |
| Mission generator | Convert the target into a time budget, steps and evidence criteria. |
| Progress and persistence | Apply guarded state transitions and save per-profile history. |

[Explore the complete architecture and data model](docs/architecture/overview.md)

## One complete learning cycle

Consider a student studying graph traversal. Their daily goal is 60 minutes, they have completed a 25-minute Focus period, and a confirmed exam is approaching. The engine can choose graph traversal for practice and allocate the remaining 35 minutes to a concrete result.

~~~mermaid
sequenceDiagram
    actor Student
    participant UI as React workspace
    participant Engine as Decision engine
    participant Mission as Mission generator
    participant Progress as Progress logic
    participant Store as Local storage
    Student->>UI: Open workspace and choose recommended work
    UI->>Engine: Goal, topics, history, local date
    Engine-->>UI: Target, kind, difficulty, minutes, reasons
    UI->>Mission: Generate selected work
    Mission-->>UI: Timed steps and evidence criteria
    UI->>Store: Save active mission
    Student->>UI: Complete steps, submit evidence and feedback
    UI->>Progress: Validate and update learning state
    Progress-->>UI: Completion, XP, mastery, review date
    UI->>Store: Persist updated profile
    Note over UI,Engine: Next recommendation uses the new state
~~~

These are local function calls and state updates, not invented REST endpoints. Invalid evidence prevents completion; unreadable references block affected mission generation; storage recovery is profile-scoped. The user may still work on other eligible goals.

## Core algorithm: adaptive recommendations

~~~mermaid
flowchart LR
    A["Context + history"] --> B{"Eligible?"}
    B -->|No| Z["Exclude"]
    B -->|Yes| C["Score learning need"]
    C --> D["Add urgency and recovery"]
    D --> E["Balance study budget"]
    E --> F["Select best target"]
    F --> G["Generate mission"]
    classDef input fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef rule fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef guard fill:#fef3c7,stroke:#d97706,color:#451a03
    classDef result fill:#d1fae5,stroke:#059669,color:#064e3b
    class A input
    class B,Z guard
    class C,D,E,F rule
    class G result
~~~

| Candidate | Illustrative base priority |
| --- | ---: |
| Due review | 220 |
| Outstanding confirmed assignment | 175 |
| Weak topic | 160 |
| Unseen topic | 120 |

The engine first excludes ineligible work, then adds context such as assessment urgency, recent feedback, weekly study pressure and inactivity. It uses stable tie-breaking, limits repeated recommendations, and protects future spaced-review dates. For example, an unseen topic with an exam in two days receives 286 points before other adjustments, which can outrank a routine review due today (220).

The mission generator distributes the available time across work and verification. After feedback, mastery is bounded to 0–100 and the next review is scheduled. Strong on-time retrieval can expand the interval from 7 to 14 to 28 days; a weak outcome shortens it to one day. Repeated same-day positive feedback does not inflate mastery.

[Full scoring policy, complexity, examples and edge cases](docs/engineering/decision-engine.md)

## Engineering journey

The important work was not adding more rules; it was making the rules agree with each other.

| Challenge | Implemented direction | Remaining limitation |
| --- | --- | --- |
| Deciding what to study | Indexed, explainable priority scoring and eligibility | Weights need learner-outcome calibration |
| Grounding tasks in course material | Confirmed structured facts, source identity and safe fallback | Layout/OCR and assessment matching are heuristic |
| Making progress meaningful | Evidence checks, mastery updates and lapse-aware review | Self-reported evidence is not verified understanding |
| Keeping time and rewards consistent | Shared Focus history, exact time allocation and idempotency guards | Browser-local state is not a trusted ledger |
| Recovering data safely | Versioned migration and profile-specific recovery | No cloud backup or transactional multi-tab storage |

[Read the five problem-solving case studies](docs/engineering/journey.md) · [V2](https://github.com/thanhtungnguyen-dev/statquest/pull/9) · [V3](https://github.com/thanhtungnguyen-dev/statquest/pull/10) · [V4](https://github.com/thanhtungnguyen-dev/statquest/pull/11)

## Why this technology stack?

| Choice | Why it fits the MVP | What it trades off |
| --- | --- | --- |
| Next.js + React | One project for landing page, routing and interactive learning workspace | More framework complexity than a plain SPA |
| TypeScript | Shared domain contracts and testable rules without a separate service | Types do not validate all runtime input |
| Deterministic rules | Explainable decisions, no inference fees, reproducible tests | Manual calibration; no open-ended tutoring |
| localStorage | No account or database setup for single-device study | Quota, recovery and cross-device limits |
| PDF.js, Mammoth, Tesseract.js | Browser-side text extraction for common course formats | OCR quality and resource cost vary |
| Node tests + browser audit + Vercel | Repeatable checks and managed web delivery | Not exhaustive device or production testing |

[Compare alternatives and architectural trade-offs](docs/architecture/decisions.md)

## Reliability and engineering quality

| Verified V4 check | Result |
| --- | --- |
| Automated tests | 207 / 207 passed |
| Additional time-zone regression | 103 / 103 each in Edmonton and Ho Chi Minh City |
| Typecheck, lint, production build | Passed |
| Browser layout and accessibility audit | Passed |
| npm audit (full and production) | 0 reported vulnerabilities at verification |

[CI evidence](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46251672282) · [Browser audit](https://github.com/thanhtungnguyen-dev/statquest/actions/runs/46251672279)

These are results from a specific V4 run, not claims of universal security, measured learning gains or enterprise scalability. Evidence checks and XP guards are client-side product rules, not an anti-tampering security boundary.

## Current limitations and direction

- **Short term:** better document parsing, explicit recovery for storage failures, more adversarial and browser tests.
- **Medium term:** evaluate recommendation quality against real study outcomes; measure ranking latency and extraction memory use.
- **Long term:** authenticated cloud sync, transactional progress updates and a migration path from local profiles. The existing SQL is a starter proposal, not a deployed database.

## Run locally

Requires Node.js 22+ and npm. No database credentials or AI API key are needed for the current learning workflow.

~~~bash
git clone https://github.com/thanhtungnguyen-dev/statquest.git
cd statquest
npm ci
npm run dev
~~~

Open [localhost:3000](http://localhost:3000) or [localhost:3000/app](http://localhost:3000/app).

~~~bash
npm run typecheck
npm run lint
npm test
npm run build
~~~

| Explore the code | Purpose |
| --- | --- |
| [src/app/](src/app/) | Routes, interface and orchestration |
| [src/lib/](src/lib/) | Rules, state transitions, extraction and persistence |
| [tests/](tests/) | Domain and regression tests |
| [docs/](docs/) | Engineering documentation and release history |

[Product specification](PRODUCT.md) · [Historical release notes](docs/OPTIMIZED_RELEASE.md) · [Proposed cloud upgrade](docs/PRODUCTION_UPGRADE.md)

---

Developed by **Thanh Tung Nguyen** as a software engineering portfolio project.
