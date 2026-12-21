# Architecture Decision Records

Why the system is built the way it is. Process: [ADR-0001](0001-record-architecture-decisions.md). New ADRs copy [`template.md`](template.md) and take the next number.

**Statuses:** `Proposed` · `Accepted`. Only current decisions are kept: a reversed decision is merged into the newest ADR on its topic. Older versions are in git history.

| ADR | Title | Status | Date |
|---|---|---|---|
| [ADR-0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted | 2026-12-21 |
| [ADR-0002](0002-openrouter-as-provider.md) | OpenRouter as the translation provider, still on `qwen-plus` | Accepted | 2026-12-21 |
| [ADR-0003](0003-worker-proxy-holds-the-key.md) | A Cloudflare Worker holds the provider key; the app ships none | Accepted | 2026-12-21 |
| [ADR-0004](0004-play-integrity-verifies-callers.md) | Play Integrity decides who may call the Worker | Accepted | 2026-12-21 |
