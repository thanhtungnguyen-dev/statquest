# Architecture overview

[Back to README](../../README.md) · [Decision engine](../engineering/decision-engine.md) · [Architecture decisions](decisions.md)

StatQuest is a browser-local learning application delivered by Next.js on Vercel. Its learning modules are independent of the presentation layer; there is no running learning backend or database.

## Runtime boundaries

~~~mermaid
flowchart TD
    Browser["Browser"] -->|"GET / or /app over HTTPS"| Host["Vercel / Next.js"]
    Host -->|"HTML, JS, CSS and assets"| UI["React application"]
    subgraph Local["Client-side learning runtime"]
      UI --> Domain["Domain functions"]
      Domain --> Rank["Recommendation and mission planning"]
      Domain --> State["Progress, goals and Focus transitions"]
      UI --> Extract["Asynchronous file extraction"]
      Extract --> Domain
      Rank --> UI
      State --> UI
      UI <-->|"Read / write serialized profile"| Storage[("localStorage")]
    end
    classDef host fill:#334155,stroke:#94a3b8,color:#fff
    classDef ui fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef process fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef data fill:#d1fae5,stroke:#059669,color:#064e3b
    class Host host
    class Browser,UI ui
    class Domain,Rank,State,Extract process
    class Storage data
~~~

- **Delivery:** [proxy.ts](../../src/proxy.ts) rewrites the root route to the welcome page. [app/page.tsx](../../src/app/app/page.tsx) exposes the learning workspace at /app. HTTPS delivers the website, not an application-specific learning API.
- **Orchestration:** [page.tsx](../../src/app/page.tsx) owns the interactive workspace and coordinates React state, local profiles, file processing and domain operations. Focus and Adventure are views of the same learning state.
- **Domain:** [src/lib](../../src/lib/) separates recommendation, mission construction, feedback, goal lifecycle, Focus timers, evidence and analytics. Typed functions can be tested without rendering the whole interface.
- **Persistence:** [storage.ts](../../src/lib/storage.ts) serializes normalized version-2 profile state, maintains the selected-profile catalog and supports older snapshots. It is not an authenticated repository or transactional database.
- **Files:** [reference-files.ts](../../src/lib/reference-files.ts) dynamically loads parsing libraries and awaits extraction. The OCR worker is terminated in a finally block. No dedicated remote extraction service or queue is implemented.

## Data model

~~~mermaid
erDiagram
    LOCAL_PROFILE ||--o{ LEARNING_GOAL : owns
    LEARNING_GOAL ||--o{ LEARNING_TOPIC : tracks
    LEARNING_GOAL ||--o{ REFERENCE_FILE : connects
    LEARNING_GOAL ||--o{ COURSE_DETAIL : confirms
    LEARNING_GOAL ||--o{ DAILY_MISSION : plans
    DAILY_MISSION ||--o{ MISSION_STEP : contains
    DAILY_MISSION ||--o| EVIDENCE : submits
    DAILY_MISSION ||--o| FEEDBACK : receives
    LOCAL_PROFILE ||--o{ FOCUS_SESSION : records
    LEARNING_GOAL ||--o{ WEEKLY_REVIEW : receives
~~~

This is a simplified **logical model of TypeScript objects**, not a deployed SQL schema. Focus sessions may optionally link to a goal, mission and step; a mission may link to a topic. Older weekly reviews may lack a goal ID.

| Entity | Main data / lifecycle |
| --- | --- |
| Profile | Local ID, preferences, XP and streak in profile state; switch or delete locally. |
| Goal | Subject, desired outcome, study budget, deadline and lifecycle; editing preserves identity. |
| Topic | Mastery, attempt count, review date and source references; feedback updates the record. |
| Course detail | Extracted title, kind, optional date, provenance and confirmation flag. |
| Mission | Unique ID, target, work steps, reward opportunity, status, evidence and feedback. |
| Focus session | Timestamp-derived timer, optional linkage, completion and reward state. |

Contracts: [types.ts](../../src/lib/types.ts). Mission generation allows one active mission per goal and at most five per profile. At most five reward-eligible mission opportunities are allocated per mission date; later work can be unrewarded practice. Focus periods have their own daily reward cap.

## Data flow and failure handling

| Operation | Processing | Failure behavior |
| --- | --- | --- |
| Open workspace | Load selected local profile and normalize older state | A corrupted selected profile may recover only its own valid mirror; otherwise return empty state. |
| Connect document | Validate file, extract text, derive facts, ask learner to confirm | Unsupported/empty/oversized input or insufficient text receives a corrective error. |
| Recommend | Index history and confirmed assessments; filter then rank eligible topics | Invalid date or unready references cannot produce an automatic target for that goal. |
| Generate mission | Select source/template and allocate minutes | Enforce active-mission caps and reference readiness; surface generation errors. |
| Complete work | Validate steps, evidence and completion time | Reject invalid evidence; prevent duplicate reward-opportunity XP. |
| Record feedback | Update topic mastery and review schedule | Invalid, duplicate or stale feedback cannot repeatedly update the topic. |
| Save profile | Write per-profile snapshot before shared mirror and catalog | Multiple writes are not atomic; quota, interrupted writes and multi-tab conflict remain risks. |

Profile boundaries are logical UI/data boundaries within the same origin, not authorization boundaries. Raw source files are not retained in the persisted state, but extracted text and provenance are. OCR libraries or optional YouTube playback may make network requests for assets or media; the study engine itself does not submit course files to a custom backend.

## Future cloud architecture — not deployed

~~~mermaid
flowchart LR
    UI["Learning workspace"] --> API["Authenticated API"]
    API --> Rules["Shared domain rules"]
    Rules --> DB[("PostgreSQL")]
    API --> Queue["Optional extraction queue"]
    Queue --> Worker["Document worker"]
    Worker --> DB
    classDef future fill:#f1f5f9,stroke:#64748b,color:#1e293b,stroke-dasharray: 5 3
    class UI,API,Rules,DB,Queue,Worker future
~~~

A cloud version should first introduce authenticated ownership, tested row-level access, atomic completion/rewards, idempotent migration and backups. Background extraction is only justified if browser resource limits become a measured problem.

The repository's [starter Supabase schema](../../supabase/schema.sql) is not the current model: it still contains one-active-goal and per-date uniqueness rules that conflict with the MVP's multi-goal and ordinal mission policy. Do not deploy it unchanged. See [production upgrade proposal](../PRODUCTION_UPGRADE.md).
