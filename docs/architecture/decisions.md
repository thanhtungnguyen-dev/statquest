# Engineering decisions and trade-offs

[Back to README](../../README.md) · [Architecture](overview.md) · [Engineering journey](../engineering/journey.md)

The comparisons below explain why the implemented stack fits a single-device learning MVP. Alternatives are retrospective engineering analysis, not claims of historical benchmarking or evaluation by the author.

## 1. Frontend and language

**Requirement:** deliver a public landing page, rich client-side workspace, consistent typed domain models and a manageable development workflow.

| Option | Advantages | Disadvantages |
| --- | --- | --- |
| **Next.js + React + TypeScript (selected)** | Shared project, routing, React ecosystem, typed learning contracts and Vercel integration | Framework and hydration complexity; runtime validation still required |
| Vite + React + TypeScript | Simpler client-only bundle and static deployment | Separate decisions for routing, rendering and hosting; less integrated landing-page framework |
| Vue + TypeScript | Good component composition and reactivity | Switching ecosystems incurs migration and learning cost; no clear requirement that warrants it |

Next.js is useful for the website and routing, not because recommendation logic needs server-side rendering. The domain rules run in the browser. A lightweight SPA would also be reasonable if server-rendered pages and integrated routing stopped being useful.

CSS and CSS Modules keep custom Focus and Adventure visuals in the existing codebase without requiring a component library. A design system or utility framework could improve consistency as the interface grows, but adds migration cost.

## 2. Recommendation algorithm

**Requirement:** reliable task selection with human-readable reasons, limited data and low runtime cost.

| Option | Advantages | Disadvantages |
| --- | --- | --- |
| **Deterministic rules (selected)** | Explainable scoring, direct regression tests, no inference service or training data | Hand-designed weights; limited semantic understanding |
| Earliest-deadline / FIFO queue | Simple and cheap | Ignores retention, mastery, available study time and recovery |
| Learned ranking model | Could optimize decisions from observed learning outcomes | Needs representative labeled outcomes, evaluation and monitoring |
| LLM-generated plans | Flexible language and open-ended tutoring | Variable output, cost, latency, grounding and privacy concerns |

Rules make it possible to validate constraints separately from scoring. A future hybrid system could retain deterministic eligibility and time/reward constraints while using a learned model for candidate ranking, but only after measuring whether the added complexity improves outcomes.

## 3. Persistence and service boundaries

**Requirement:** support multiple local profiles, versioned progress and minimal onboarding without operating a database.

| Option | Advantages | Disadvantages |
| --- | --- | --- |
| **localStorage (selected)** | Simple serialization, no account/server setup, immediate local reads | Synchronous writes, quotas, no atomic multi-record transactions or device sync |
| IndexedDB | Asynchronous structured local storage and larger datasets | Migration and transaction-management complexity; still device-local |
| Authenticated PostgreSQL | Durable relationships, constraints, transactions, multi-device access | Requires account system, API authorization, deployment, migrations, backups and operational cost |

The current domain modules are logical boundaries, not microservices or a formal repository interface. Splitting them into network services would add coordination and failure modes without a demonstrated need. IndexedDB would be a reasonable next step if local payload size or blocking writes become measurable problems. PostgreSQL becomes appropriate for authenticated synchronization and server-owned progress.

REST vs GraphQL is not a current production decision because no learning API exists. If cloud sync is added, a small REST-style interface or transactional server actions could cover goal, mission and feedback operations; GraphQL becomes worth considering if multiple clients require flexible complex queries. All writes would need explicit authorization and idempotency regardless of transport.

## 4. Course-document processing

**Requirement:** accept common student documents without a custom remote extraction service.

| Option | Advantages | Disadvantages |
| --- | --- | --- |
| **PDF.js + Mammoth + Tesseract.js (selected)** | Common formats, client-side extraction, OCR for PNG/JPG, lazy-loaded libraries | Layout loss, English OCR limits, CPU/memory use; scanned PDFs may fail |
| Server-side parsers / OCR workers | Centralized resource control, queues, better observability | Uploads sensitive documents, server compute/storage and network failure |
| Managed document AI API | Potentially stronger layout recognition | Usage cost, third-party data handling and vendor dependency |

The current pipeline restricts file count, bytes and retained text, then requires confirmation for reviewed course context. It does not automatically understand every syllabus layout. A background service should be introduced only if browser processing becomes a bottleneck, with privacy controls and explicit retention policies.

## 5. Testing and deployment

| Option | Advantages | Disadvantages |
| --- | --- | --- |
| **Node test runner + TypeScript (selected)** | Direct tests of pure domain rules; small test-tool footprint | Less specialized mocking/UI tooling |
| Vitest / Jest | Rich mocking, coverage and ecosystem tooling | Additional configuration and dependency overhead |
| **Playwright browser audit (selected)** | Exercise real browser layouts and accessibility checks | Does not prove usability or exhaustive compatibility |
| **Vercel + GitHub Actions (selected)** | Managed Next.js delivery, previews and repeatable checks | Hosting limits, platform coupling and dependence on CI runner availability |
| Static hosting / self-managed server | More control over deployment topology | Additional framework adaptation or operational burden |

The V4 workflow adds dependency-audit gates and local-date regression tests. CI and managed deployment reduce operational work, but do not replace production monitoring or an independent security review.

## Decision summary

The core trade-off is deliberate: keep deterministic business rules and local data in one application while validating correctness rigorously. Add a backend, queues, cache or model inference when an observed requirement justifies it, not to make the architecture diagram more impressive.

[Implementation and release evidence](../OPTIMIZED_RELEASE.md) · [Proposed production upgrade](../PRODUCTION_UPGRADE.md)
