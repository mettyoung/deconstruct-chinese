# ADR-0001: Record architecture decisions

| Status | Date | Related |
|---|---|---|
| Accepted | 2026-12-21 | — |

## Context

Decisions are spread across CLAUDE.md, FR specs and commit messages. The provider has changed several times (Qwen, OpenRouter, Doubao, Qwen again) with no record of why.

## Decision

Record each significant architecture or tech-design decision as an ADR in `docs/adr/NNNN-<slug>.md`, using [`template.md`](template.md). Same process as GetWorkDone.
- ADRs hold only **current** decisions. A reversed decision is merged into the newest ADR on that topic; git history keeps the old version.
- Feature specs (`docs/specs/frN-<slug>.md`) describe *what is built* and link to ADRs for *why*.
- Earlier decisions aren't backfilled. They get an ADR when they next change.

## Consequences

- The reason for a choice can be found without reading old commits.
- Small overhead per decision; local choices stay in the spec or code comments.

## Alternatives considered

- **Keep decisions inside each spec:** they get buried, and one that spans several FRs has no home.
- **Keep them in CLAUDE.md:** it's loaded into every session, so it should stay short.
